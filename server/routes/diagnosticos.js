const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { STAGE_LABELS, STAGE_ROLE, stageIndex } = require('../constants');
const { huella, limiteFirma } = require('../seguridad');
const { getScope, visibleClause, requireDiagnosticoVisible } = require('../access');
const { sendEmailNotif } = require('../mailer');
const { generarDiagnosticoPDF, pngDecodeOk } = require('../pdfDiagnostico');
const { generarConformidadPDF } = require('../conformidadPDF');
const { guardarCalculos, datosParaMostrar } = require('../calculos');
const { generateConformidadDraft } = require('../informe');
const { listarVisitas } = require('./seguimiento');
const motor = require('../../form/motor');

const router = express.Router();
router.use(requireAuth);
router.param('id', requireDiagnosticoVisible);

// La firma dibujada tiene que ser un PNG que se pueda leer.
function firmaValida(imagen) {
  const m = /^data:image\/png;base64,(.+)$/.exec(String(imagen || ''));
  return !!m && pngDecodeOk(Buffer.from(m[1], 'base64'));
}

const canEdit = (req, diag) => req.user.role === 'tecnico' && diag.doc_status === 'borrador';

async function loadDiag(id) {
  const { rows } = await db.query('SELECT * FROM diagnosticos WHERE id = $1', [id]);
  return rows[0] || null;
}
async function fotosCount(id) {
  const { rows } = await db.query('SELECT count(*)::int AS n FROM fotos WHERE diagnostico_id = $1', [id]);
  return rows[0].n;
}

// Solo las firmas pedidas: el PDF que se adjunta a cada aviso tiene que
// incluir únicamente las firmas hechas hasta ese punto del circuito.
async function loadSignatures(diagId, roles) {
  const { rows } = await db.query(
    `SELECT role, usuario, ts, geo, hash, signature_image, con_observaciones, observaciones, informe
     FROM signatures WHERE diagnostico_id = $1 AND role = ANY($2)`,
    [diagId, roles]
  );
  const out = {};
  for (const s of rows) {
    out[s.role] = {
      usuario: s.usuario, timestamp: s.ts, geo: s.geo, hash: s.hash, image: s.signature_image,
      conObservaciones: s.con_observaciones, observaciones: s.observaciones, informe: s.informe
    };
  }
  return out;
}

async function fullPayload(diag) {
  const [fotosRes, sigRes, histRes, visitas] = await Promise.all([
    db.query('SELECT id, slot_index, filename, mimetype, lat, lng, url, created_at FROM fotos WHERE diagnostico_id = $1 ORDER BY slot_index', [diag.id]),
    db.query('SELECT role, usuario, ts, geo, hash, signature_image, con_observaciones, observaciones, informe FROM signatures WHERE diagnostico_id = $1', [diag.id]),
    db.query('SELECT ts, usuario, evento, detalle, tipo FROM historial WHERE diagnostico_id = $1 ORDER BY ts ASC', [diag.id]),
    listarVisitas(diag.id)
  ]);
  const signatures = { tecnico: null, provincia: null, cfi: null };
  for (const s of sigRes.rows) {
    signatures[s.role] = {
      usuario: s.usuario, timestamp: s.ts, geo: s.geo, hash: s.hash, image: s.signature_image,
      conObservaciones: s.con_observaciones, observaciones: s.observaciones, informe: s.informe
    };
  }
  const nFotos = fotosRes.rows.length;
  // Los diagnósticos guardados antes de agregar un campo nuevo se normalizan
  // al abrirlos, así las solapas nuevas no se rompen.
  const { data, calculos, validacion } = await datosParaMostrar(diag, nFotos);
  return {
    id: diag.id, data, calculos,
    docStatus: diag.doc_status,
    rejection: diag.rejection,
    informeConformidad: diag.informe_conformidad,
    createdAt: diag.created_at, updatedAt: diag.updated_at,
    fotos: fotosRes.rows, signatures, historial: histRes.rows, visitas,
    completeness: motor.completeness(data, nFotos),
    validacion,
    stageLabel: STAGE_LABELS[diag.doc_status]
  };
}

// ---------- listado ----------
router.get('/', async (req, res, next) => {
  try {
    const v = visibleClause(await getScope(req.user));
    const { rows } = await db.query(
      `SELECT d.*, (SELECT count(*)::int FROM fotos f WHERE f.diagnostico_id = d.id) AS n_fotos
       FROM diagnosticos d LEFT JOIN users cu ON cu.id = d.created_by
       WHERE ${v.sql} ORDER BY d.updated_at DESC`,
      v.params
    );
    res.json(rows.map((d) => ({
      id: d.id,
      productor: d.data.productor || '',
      establecimiento: d.data.establecimiento || '',
      provincia: d.data.provincia || '',
      deptoLocalidad: d.data.deptoLocalidad || '',
      cuit: d.data.cuit || '',
      docStatus: d.doc_status,
      stageLabel: STAGE_LABELS[d.doc_status],
      updatedAt: d.updated_at,
      completenessPct: motor.completeness(d.data, d.n_fotos).pct
    })));
  } catch (e) { next(e); }
});

// ---------- crear ----------
router.post('/', requireRole('tecnico'), async (req, res, next) => {
  try {
    // La provincia del técnico se precarga, porque cada uno atiende una sola.
    const { rows: u } = await db.query('SELECT provincia FROM users WHERE id = $1', [req.user.id]);
    const data = motor.emptyData();
    if (u[0] && u[0].provincia) data.provincia = u[0].provincia;
    const { rows } = await db.query(
      `INSERT INTO diagnosticos (data, doc_status, created_by) VALUES ($1,'borrador',$2) RETURNING *`,
      [data, req.user.id]
    );
    await db.query(
      `INSERT INTO historial (diagnostico_id, usuario, evento, detalle, tipo) VALUES ($1,$2,'Diagnóstico creado','','ok')`,
      [rows[0].id, req.user.username]
    );
    res.status(201).json(await fullPayload(rows[0]));
  } catch (e) { next(e); }
});

// ---------- detalle ----------
router.get('/:id', async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });
    res.json(await fullPayload(diag));
  } catch (e) { next(e); }
});

// ---------- guardado automático ----------
router.put('/:id/data', async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });
    if (!canEdit(req, diag)) return res.status(403).json({ error: 'El diagnóstico está bloqueado para edición.' });
    const nueva = req.body && req.body.data;
    if (!nueva || typeof nueva !== 'object') return res.status(400).json({ error: 'Falta el cuerpo "data"' });
    const { rows } = await db.query(
      `UPDATE diagnosticos SET data = $1, updated_at = now() WHERE id = $2 AND doc_status = 'borrador' RETURNING *`,
      [nueva, diag.id]
    );
    if (!rows[0]) return res.status(403).json({ error: 'El diagnóstico está bloqueado para edición.' });
    res.json(await fullPayload(rows[0]));
  } catch (e) { next(e); }
});

// ---------- PDF ----------
router.get('/:id/pdf', async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });
    const [sigs, visitas, nFotos] = await Promise.all([
      loadSignatures(diag.id, ['tecnico', 'provincia', 'cfi']), listarVisitas(diag.id), fotosCount(diag.id)
    ]);
    const { data, validacion } = await datosParaMostrar(diag, nFotos);
    const pdf = await generarDiagnosticoPDF({ id: diag.id, data, docStatus: diag.doc_status, signatures: sigs, visitas, validacion });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="diagnostico-ganaderia-${diag.id}.pdf"`);
    res.send(pdf);
  } catch (e) { next(e); }
});

router.get('/:id/conformidad-pdf', async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });
    if (!diag.informe_conformidad) return res.status(404).json({ error: 'Todavía no hay Conformidad Técnica redactada.' });
    const sigs = await loadSignatures(diag.id, ['cfi']);
    const cfiSig = sigs.cfi;
    let signer = null;
    if (cfiSig) {
      const { rows } = await db.query('SELECT nombre FROM users WHERE username = $1', [cfiSig.usuario]);
      signer = rows[0] && rows[0].nombre;
    }
    const { validacion } = await datosParaMostrar(diag, await fotosCount(diag.id));
    const pdf = await generarConformidadPDF({
      informe: diag.informe_conformidad, signer,
      signedAt: cfiSig ? cfiSig.timestamp : null,
      signatureImage: cfiSig ? cfiSig.image : null,
      avisos: validacion.avisos
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="conformidad-tecnica-${diag.id}.pdf"`);
    res.send(pdf);
  } catch (e) { next(e); }
});

// ---------- Conformidad Técnica ----------
router.post('/:id/informe/generar', requireRole('cfi'), async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });
    if (diag.doc_status !== 'firmado_provincia') return res.status(403).json({ error: 'No es el turno de CFI todavía.' });
    const { data, validacion } = await datosParaMostrar(diag, await fotosCount(diag.id));
    const texto = generateConformidadDraft(data, validacion);
    await db.query('UPDATE diagnosticos SET informe_conformidad = $1, updated_at = now() WHERE id = $2', [texto, diag.id]);
    await db.query(
      `INSERT INTO historial (diagnostico_id, usuario, evento, detalle, tipo)
       VALUES ($1,$2,'Borrador de Conformidad Técnica generado','Generación automática desde los datos del diagnóstico','ok')`,
      [diag.id, req.user.username]
    );
    res.json({ informeConformidad: texto });
  } catch (e) { next(e); }
});

router.put('/:id/informe', requireRole('cfi'), async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });
    if (diag.doc_status !== 'firmado_provincia') return res.status(403).json({ error: 'No es el turno de CFI todavía.' });
    const texto = String((req.body && req.body.texto) || '');
    await db.query('UPDATE diagnosticos SET informe_conformidad = $1, updated_at = now() WHERE id = $2', [texto, diag.id]);
    res.json({ informeConformidad: texto });
  } catch (e) { next(e); }
});

// ---------- firmar / devolver ----------
router.post('/:id/firmar', limiteFirma, async (req, res, next) => {
  try {
    const diag = await loadDiag(req.params.id);
    if (!diag) return res.status(404).json({ error: 'No encontrado' });

    const { action, password, observaciones, signatureImage, geo } = req.body || {};
    if (!['validar', 'rechazar'].includes(action)) return res.status(400).json({ error: 'Acción inválida' });

    const esperado = STAGE_ROLE[stageIndex(diag.doc_status)];
    if (req.user.role !== esperado) {
      return res.status(403).json({ error: `No corresponde a tu rol firmar en esta etapa (le toca a ${esperado}).` });
    }

    // Reautenticación obligatoria para cualquier acto de firma o devolución.
    const bcrypt = require('bcryptjs');
    const { rows: urows } = await db.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const dbUser = urows[0];
    if (!password || !(await bcrypt.compare(password, dbUser.password_hash))) {
      return res.status(401).json({ error: 'Contraseña incorrecta. Confirmá tu identidad para continuar.' });
    }

    const establecimiento = diag.data.establecimiento;
    const productor = diag.data.productor;

    if (action === 'rechazar') {
      if (req.user.role === 'tecnico') return res.status(400).json({ error: 'El técnico no puede devolver, solo firmar.' });
      const motivo = (observaciones || '').trim();
      if (!motivo) return res.status(400).json({ error: 'Para devolver, contá el motivo en observaciones.' });

      const rejection = { by: req.user.role, label: req.user.rolLabel, motivo, timestamp: new Date().toISOString() };
      const borra = req.user.role === 'provincia' ? 'tecnico' : 'provincia';
      const vuelveA = req.user.role === 'provincia' ? 'borrador' : 'firmado_tecnico';
      const aQuien = req.user.role === 'provincia' ? 'al Técnico de campo' : 'al Responsable provincial';

      await db.query('DELETE FROM signatures WHERE diagnostico_id = $1 AND role = $2', [diag.id, borra]);
      await db.query('UPDATE diagnosticos SET doc_status = $1, rejection = $2, updated_at = now() WHERE id = $3', [vuelveA, rejection, diag.id]);
      await db.query(
        `INSERT INTO historial (diagnostico_id, usuario, evento, detalle, tipo) VALUES ($1,$2,$3,$4,'danger')`,
        [diag.id, req.user.username, `Devuelto por ${req.user.rolLabel} ${aQuien}`, motivo]
      );
      await sendEmailNotif(diag.id, establecimiento, productor,
        req.user.role === 'provincia' ? 'rechazo_provincia' : 'rechazo_cfi', { motivo });
      return res.json(await fullPayload(await loadDiag(diag.id)));
    }

    // --- validar ---
    if (!firmaValida(signatureImage)) return res.status(400).json({ error: 'Falta la firma dibujada.' });
    if (req.user.role === 'cfi' && !String(diag.informe_conformidad || '').trim()) {
      return res.status(400).json({ error: 'Falta redactar la Conformidad Técnica antes de validar.' });
    }
    const nFotos = await fotosCount(diag.id);
    const data = motor.normalizar(diag.data);
    if (req.user.role === 'tecnico') {
      const v = motor.validar(data, nFotos);
      const faltan = [...v.faltan, ...v.errores.map((e) => e.texto)];
      if (faltan.length) return res.status(400).json({ error: 'Faltan datos obligatorios antes de firmar.', faltan });
    }

    const obsText = (observaciones || '').trim();
    const esRevisor = req.user.role === 'provincia' || req.user.role === 'cfi';
    const timestamp = new Date();
    // Huella SHA-256 del contenido firmado.
    const hash = huella(JSON.stringify(data) + req.user.role + timestamp.toISOString());
    const informe = req.user.role === 'cfi' ? diag.informe_conformidad : null;

    await db.query(
      `INSERT INTO signatures (diagnostico_id, role, usuario, ts, geo, hash, signature_image, con_observaciones, observaciones, informe)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (diagnostico_id, role) DO UPDATE SET
         usuario = EXCLUDED.usuario, ts = EXCLUDED.ts, geo = EXCLUDED.geo, hash = EXCLUDED.hash,
         signature_image = EXCLUDED.signature_image, con_observaciones = EXCLUDED.con_observaciones,
         observaciones = EXCLUDED.observaciones, informe = EXCLUDED.informe`,
      [diag.id, req.user.role, req.user.username, timestamp, geo || 'Sin geolocalización', hash,
        signatureImage || null, esRevisor && !!obsText, obsText, informe]
    );

    if (req.user.role === 'tecnico') await guardarCalculos(diag.id, data, nFotos);

    const siguiente = { tecnico: 'firmado_tecnico', provincia: 'firmado_provincia', cfi: 'firmado_cfi' }[req.user.role];
    await db.query('UPDATE diagnosticos SET doc_status = $1, rejection = NULL, updated_at = now() WHERE id = $2', [siguiente, diag.id]);

    const EVENTO = {
      tecnico: ['Firmado por Técnico de campo', 'Identidad reautenticada'],
      provincia: ['Validado y firmado por Responsable provincial', obsText ? 'Con observaciones' : 'Sin observaciones'],
      cfi: ['Validado y firmado por Técnico CFI', obsText ? 'Con observaciones sujetas a complementación' : 'Sin observaciones']
    }[req.user.role];
    await db.query(
      `INSERT INTO historial (diagnostico_id, usuario, evento, detalle, tipo) VALUES ($1,$2,$3,$4,$5)`,
      [diag.id, req.user.username, EVENTO[0], EVENTO[1], obsText && esRevisor ? 'warn' : 'ok']
    );

    const roles = { tecnico: ['tecnico'], provincia: ['tecnico', 'provincia'], cfi: ['tecnico', 'provincia', 'cfi'] }[req.user.role];
    const sigs = await loadSignatures(diag.id, roles);
    const { data: firmado, validacion } = await datosParaMostrar(diag, nFotos);
    const pdf = await generarDiagnosticoPDF({ id: diag.id, data: firmado, docStatus: siguiente, signatures: sigs, validacion });
    const nombrePdf = { tecnico: 'firmado-tecnico', provincia: 'firmado-provincia', cfi: 'firmado-final' }[req.user.role];
    const adjuntos = [{ filename: `diagnostico-ganaderia-${diag.id}-${nombrePdf}.pdf`, content: pdf }];

    if (req.user.role === 'cfi') {
      adjuntos.push({
        filename: `conformidad-tecnica-${diag.id}.pdf`,
        content: await generarConformidadPDF({
          informe, signer: req.user.nombre, signedAt: timestamp,
          signatureImage: signatureImage || null, avisos: validacion.avisos
        })
      });
    }
    await sendEmailNotif(diag.id, establecimiento, productor, `firma_${req.user.role}`, {
      conObservaciones: esRevisor && !!obsText, observaciones: obsText, attachments: adjuntos
    });

    res.json(await fullPayload(await loadDiag(diag.id)));
  } catch (e) { next(e); }
});

module.exports = router;
