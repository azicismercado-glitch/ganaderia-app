// Visitas de seguimiento, habilitadas recién cuando CFI valida el diagnóstico.
// Van en una tabla aparte (no en diagnosticos.data) para no alterar nunca el
// contenido firmado: la huella de cada firma se calcula sobre "data", y el
// seguimiento sigue creciendo después de la última firma.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { esFotoDeSitio } = require('../cloudinary');

const router = express.Router();
router.use(requireAuth);
router.param('id', require('../access').requireDiagnosticoVisible);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS seguimiento_visitas (
  id SERIAL PRIMARY KEY,
  diagnostico_id INTEGER NOT NULL REFERENCES diagnosticos(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  avance_obra INTEGER CHECK (avance_obra BETWEEN 0 AND 100),
  indicadores JSONB NOT NULL DEFAULT '[]'::jsonb,
  sitios JSONB NOT NULL DEFAULT '[]'::jsonb,
  observaciones TEXT NOT NULL DEFAULT '',
  usuario TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_seguimiento_diag ON seguimiento_visitas(diagnostico_id);
ALTER TABLE seguimiento_visitas ADD COLUMN IF NOT EXISTS sitios JSONB NOT NULL DEFAULT '[]'::jsonb;`;

const ensureSchema = () => db.query(SCHEMA);

async function listarVisitas(diagId) {
  const { rows } = await db.query(
    `SELECT id, to_char(fecha,'YYYY-MM-DD') AS fecha, avance_obra AS "avanceObra",
            indicadores, sitios, observaciones, usuario,
            created_at AS "createdAt", updated_at AS "updatedAt"
     FROM seguimiento_visitas WHERE diagnostico_id = $1 ORDER BY fecha ASC, id ASC`,
    [diagId]
  );
  return rows;
}

function compararConProyectado(valor, proyectada) {
  const real = Number(valor), proy = Number(proyectada);
  if (String(valor ?? '').trim() === '' || String(proyectada ?? '').trim() === '' || isNaN(real) || isNaN(proy)) return '';
  return real > proy ? 'Mayor al proyectado' : real === proy ? 'Igual al proyectado' : 'Menor al proyectado';
}

// Valida lo que manda el formulario y completa el resultado de cada indicador
// contra la situación proyectada DECLARADA EN EL DIAGNÓSTICO (no la que mande
// el navegador), para que la comparación no se pueda alterar.
const FOTOS_VISITA = ['fotoPanoramica', 'fotoSuelo'];
function fotosVisita(fotos, diagId) {
  const out = {};
  for (const k of FOTOS_VISITA) {
    const f = fotos && fotos[k];
    if (!f || !esFotoDeSitio(diagId, f.filename) || !/^https:\/\/res\.cloudinary\.com\//.test(String(f.url))) continue;
    out[k] = { filename: f.filename, url: f.url, mimetype: String(f.mimetype || ''), lat: f.lat ?? null, lng: f.lng ?? null, fecha: f.fecha || null };
  }
  return out;
}

function normalizarVisita(body, diagData, diagId) {
  const fecha = String(body.fecha || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(Date.parse(fecha))) return { error: 'Falta la fecha de la visita.' };

  let avance = body.avanceObra;
  if (avance === '' || avance == null) avance = null;
  else {
    avance = Math.round(Number(avance));
    if (isNaN(avance) || avance < 0 || avance > 100) return { error: 'El avance de obra tiene que estar entre 0 y 100%.' };
  }

  const declarados = Array.isArray(diagData.indicadores) ? diagData.indicadores : [];
  const indicadores = (Array.isArray(body.indicadores) ? body.indicadores : [])
    .map((e) => {
      const base = declarados.find((i) => i.indicador === e.indicador);
      if (!base || String(e.valor ?? '').trim() === '') return null;
      return {
        indicador: base.indicador, unidad: base.unidad || '', proyectada: base.proyectada || '',
        valor: String(e.valor).trim(), logrado: compararConProyectado(e.valor, base.proyectada)
      };
    })
    .filter(Boolean);

  // Monitoreo por sitio (módulo regenerativo, GRASS 6.0): los sitios declarados en
  // el diagnóstico son la referencia; la visita solo agrega las mediciones.
  const sitiosDeclarados = Array.isArray(diagData.sitios) ? diagData.sitios : [];
  const sitios = (Array.isArray(body.sitios) ? body.sitios : [])
    .map((s) => {
      const base = sitiosDeclarados.find((x) => x.nombre === s.nombre);
      if (!base) return null;
      return { nombre: base.nombre, ambiente: base.ambiente || '', mediciones: s.mediciones && typeof s.mediciones === 'object' ? s.mediciones : {}, fotos: fotosVisita(s.fotos, diagId) };
    })
    .filter(Boolean);

  return { fecha, avance, indicadores, sitios, observaciones: String(body.observaciones || '').trim() };
}

async function cargarDiagParaVisita(req, res) {
  const { rows } = await db.query('SELECT id, data, doc_status FROM diagnosticos WHERE id = $1', [req.params.id]);
  const diag = rows[0];
  if (!diag) { res.status(404).json({ error: 'No encontrado' }); return null; }
  if (req.user.role !== 'tecnico') { res.status(403).json({ error: 'Solo el técnico puede cargar visitas de seguimiento.' }); return null; }
  if (diag.doc_status !== 'firmado_cfi') { res.status(403).json({ error: 'El seguimiento se habilita cuando CFI valida el diagnóstico.' }); return null; }
  return diag;
}

const registrarHistorial = (diagId, usuario, evento, detalle) => db.query(
  `INSERT INTO historial (diagnostico_id, usuario, evento, detalle, tipo) VALUES ($1,$2,$3,$4,'ok')`,
  [diagId, usuario, evento, detalle]
);
const fechaAR = (iso) => iso.split('-').reverse().join('/');

router.get('/:id/seguimiento', async (req, res, next) => {
  try { res.json(await listarVisitas(req.params.id)); } catch (e) { next(e); }
});

router.post('/:id/seguimiento', async (req, res, next) => {
  try {
    const diag = await cargarDiagParaVisita(req, res);
    if (!diag) return;
    const v = normalizarVisita(req.body || {}, diag.data, diag.id);
    if (v.error) return res.status(400).json({ error: v.error });
    await db.query(
      `INSERT INTO seguimiento_visitas (diagnostico_id, fecha, avance_obra, indicadores, sitios, observaciones, usuario)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [diag.id, v.fecha, v.avance, JSON.stringify(v.indicadores), JSON.stringify(v.sitios), v.observaciones, req.user.username]
    );
    await registrarHistorial(diag.id, req.user.username, 'Visita de seguimiento registrada', `Visita del ${fechaAR(v.fecha)}`);
    res.status(201).json(await listarVisitas(diag.id));
  } catch (e) { next(e); }
});

router.put('/:id/seguimiento/:visitaId', async (req, res, next) => {
  try {
    const diag = await cargarDiagParaVisita(req, res);
    if (!diag) return;
    const v = normalizarVisita(req.body || {}, diag.data, diag.id);
    if (v.error) return res.status(400).json({ error: v.error });
    const { rowCount } = await db.query(
      `UPDATE seguimiento_visitas SET fecha=$1, avance_obra=$2, indicadores=$3, sitios=$4, observaciones=$5, updated_at=now()
       WHERE id=$6 AND diagnostico_id=$7`,
      [v.fecha, v.avance, JSON.stringify(v.indicadores), JSON.stringify(v.sitios), v.observaciones, req.params.visitaId, diag.id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Visita no encontrada' });
    await registrarHistorial(diag.id, req.user.username, 'Visita de seguimiento modificada', `Visita del ${fechaAR(v.fecha)}`);
    res.json(await listarVisitas(diag.id));
  } catch (e) { next(e); }
});

router.delete('/:id/seguimiento/:visitaId', async (req, res, next) => {
  try {
    const diag = await cargarDiagParaVisita(req, res);
    if (!diag) return;
    const { rows } = await db.query(
      `DELETE FROM seguimiento_visitas WHERE id=$1 AND diagnostico_id=$2 RETURNING to_char(fecha,'YYYY-MM-DD') AS fecha`,
      [req.params.visitaId, diag.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Visita no encontrada' });
    await registrarHistorial(diag.id, req.user.username, 'Visita de seguimiento eliminada', `Visita del ${fechaAR(rows[0].fecha)}`);
    res.json(await listarVisitas(diag.id));
  } catch (e) { next(e); }
});

module.exports = { router, ensureSchema, listarVisitas, compararConProyectado };
