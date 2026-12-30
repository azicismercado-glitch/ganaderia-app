// Importación de un diagnóstico cargado sin conexión.
//
// El formulario offline (server/offline.js) exporta un .json con esta forma:
//   { data: {...}, fotos: [{ slotIndex, dataUrl, mimetype, lat, lng }] }
//
// Las fotos y los adjuntos viajan en base64 adentro del archivo, porque se
// cargaron sin servidor. Acá se decodifican y se suben igual que si se
// hubieran cargado de a uno desde la app.
//
// Qué adjuntos existen NO está escrito a mano: sale de la definición del
// formulario, a través de la lista que arma routes/documentos.js.
const express = require('express');
const path = require('path');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { subirBuffer, configured, nombreFotoSitio } = require('../cloudinary');
const motor = require('../../form/motor');
const { DOCUMENTOS } = require('./documentos');

const router = express.Router();
const LIMITE_IMPORT = '80mb';

// Separa un dataUrl en tipo y bytes. Un archivo sin tipo conocido (un KMZ,
// por ejemplo) llega como "data:;base64,...", así que el tipo puede venir
// vacío y eso es válido.
function partirDataUrl(dataUrl) {
  const m = /^data:([^;,]*)(?:;[^,]*)?;base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  return { mimetype: m[1] || '', buffer: Buffer.from(m[2], 'base64') };
}

const leerAnidado = (data, doc) => (doc.anidado ? (data[doc.campo] || {})[doc.anidado] : data[doc.campo]);
function escribirAnidado(data, doc, valor) {
  if (!doc.anidado) return Object.assign({}, data, { [doc.campo]: valor });
  return Object.assign({}, data, {
    [doc.campo]: Object.assign({}, data[doc.campo] || { puntos: [] }, { [doc.anidado]: valor })
  });
}

router.post('/import', requireAuth, requireRole('tecnico'), express.json({ limit: LIMITE_IMPORT }), async (req, res, next) => {
  try {
    const payload = req.body || {};
    const data = payload.data;
    if (!data || typeof data !== 'object') {
      return res.status(400).json({ error: 'El archivo no tiene datos de diagnóstico. ¿Es el .json que exporta el formulario sin conexión?' });
    }

    const avisos = [];
    const hayArchivos = (Array.isArray(payload.fotos) && payload.fotos.length)
      || motor.fotosDeItems(data).some((x) => x.foto.dataUrl)
      || DOCUMENTOS.some((doc) => { const a = leerAnidado(data, doc); return a && a.dataUrl; });
    if (hayArchivos && !configured()) {
      avisos.push('El almacenamiento de archivos no está configurado (falta CLOUDINARY_URL), así que las fotos y los adjuntos no se pudieron subir. El resto de los datos sí se importó.');
    }

    // Los adjuntos se apartan antes de crear el diagnóstico: se suben después,
    // que es cuando existe el id con el que se arma la carpeta.
    const adjuntos = [];
    const limpia = motor.normalizar(Object.assign({}, data));
    for (const doc of DOCUMENTOS) {
      const a = leerAnidado(limpia, doc);
      if (a && a.dataUrl) {
        adjuntos.push({ doc, archivo: a });
        Object.assign(limpia, escribirAnidado(limpia, doc, null));
      }
    }

    // Lo mismo con las fotos de cada sitio.
    const deSitios = motor.fotosDeItems(limpia);
    for (const x of deSitios) x.item[x.sub.k] = null;

    const { rows } = await db.query(
      `INSERT INTO diagnosticos (data, doc_status, created_by) VALUES ($1,'borrador',$2) RETURNING *`,
      [limpia, req.user.id]
    );
    const diag = rows[0];
    await db.query(
      `INSERT INTO historial (diagnostico_id, usuario, evento, detalle, tipo)
       VALUES ($1,$2,'Diagnóstico creado','Importado desde la carga sin conexión','ok')`,
      [diag.id, req.user.username]
    );

    // ---- fotos ----
    let fotosOk = 0;
    for (const f of (Array.isArray(payload.fotos) ? payload.fotos : [])) {
      if (!f || f.slotIndex == null) continue;
      const partes = partirDataUrl(f.dataUrl);
      if (!partes || !configured()) continue;
      try {
        const mimetype = f.mimetype || partes.mimetype || 'image/jpeg';
        const subida = await subirBuffer(partes.buffer, {
          folder: `ganaderia-app/${diag.id}/fotos`, publicId: `slot-${f.slotIndex}-${Date.now()}`, mimetype
        });
        await db.query(
          `INSERT INTO fotos (diagnostico_id, slot_index, filename, mimetype, lat, lng, url)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (diagnostico_id, slot_index) DO UPDATE SET
             filename = EXCLUDED.filename, mimetype = EXCLUDED.mimetype,
             lat = EXCLUDED.lat, lng = EXCLUDED.lng, url = EXCLUDED.url, created_at = now()`,
          [diag.id, f.slotIndex, subida.public_id, mimetype,
            f.lat != null ? Number(f.lat) : null, f.lng != null ? Number(f.lng) : null, subida.secure_url]
        );
        fotosOk++;
      } catch (e) {
        avisos.push(`No se pudo subir la foto ${f.slotIndex + 1}: ${e.message}`);
      }
    }

    // ---- adjuntos ----
    // Se relee "data" de la base antes de cada actualización: si no, el paso
    // siguiente pisa lo que guardó el anterior.
    let adjuntosOk = 0;
    for (const { doc, archivo } of adjuntos) {
      const partes = partirDataUrl(archivo.dataUrl);
      if (!partes || !configured()) continue;
      try {
        const mimetype = archivo.mimetype || partes.mimetype || 'application/octet-stream';
        const esImagen = /^image\//.test(mimetype);
        const ext = esImagen ? '' : (path.extname(archivo.originalName || '') || '.pdf');
        const subida = await subirBuffer(partes.buffer, {
          folder: `ganaderia-app/${diag.id}`, publicId: `${doc.prefijo}-${Date.now()}${ext}`, mimetype
        });
        const { rows: actual } = await db.query('SELECT data FROM diagnosticos WHERE id = $1', [diag.id]);
        const nueva = escribirAnidado(actual[0].data, doc, {
          filename: subida.public_id,
          originalName: archivo.originalName || doc.prefijo,
          mimetype,
          url: subida.secure_url
        });
        await db.query('UPDATE diagnosticos SET data = $1, updated_at = now() WHERE id = $2', [nueva, diag.id]);
        adjuntosOk++;
      } catch (e) {
        avisos.push(`No se pudo subir el adjunto "${archivo.originalName || doc.campo}": ${e.message}`);
      }
    }

    // ---- fotos de los sitios ---- (de a cuatro, que pueden ser muchas)
    const pendientes = deSitios.filter((x) => x.foto.dataUrl);
    const subirSitio = async ({ campo, i, item, sub, foto }) => {
      const partes = partirDataUrl(foto.dataUrl);
      if (!partes || !configured()) return;
      try {
        const mimetype = foto.mimetype || partes.mimetype || 'image/jpeg';
        const subida = await subirBuffer(partes.buffer, { publicId: nombreFotoSitio(diag.id), mimetype });
        await db.query(
          'UPDATE diagnosticos SET data = jsonb_set(data, $2::text[], $3::jsonb), updated_at = now() WHERE id = $1',
          [diag.id, [campo.k, String(i), sub.k], JSON.stringify({
            filename: subida.public_id, url: subida.secure_url, mimetype,
            lat: foto.lat ?? null, lng: foto.lng ?? null, fecha: foto.fecha || null
          })]
        );
        fotosOk++;
      } catch (e) {
        avisos.push(`No se pudo subir la ${sub.label.toLowerCase()} de "${item.nombre || 'sitio ' + (i + 1)}": ${e.message}`);
      }
    };
    while (pendientes.length) await Promise.all(pendientes.splice(0, 4).map(subirSitio));

    const { rows: final } = await db.query('SELECT * FROM diagnosticos WHERE id = $1', [diag.id]);
    res.status(201).json({
      id: diag.id,
      fotos: fotosOk,
      adjuntos: adjuntosOk,
      avisos,
      data: motor.normalizar(final[0].data)
    });
  } catch (e) { next(e); }
});

module.exports = router;
