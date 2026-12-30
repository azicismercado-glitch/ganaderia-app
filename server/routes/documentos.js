// Archivos adjuntos de un diagnóstico. Las rutas NO están escritas a mano:
// se generan recorriendo la definición del formulario y tomando todos los
// campos de tipo "archivo" y "contorno". Agregar un adjunto nuevo al
// formulario alcanza para que su ruta exista.
const express = require('express');
const multer = require('multer');
const path = require('path');
const db = require('../db');
const { requireAuth } = require('../auth');
const { subirBuffer, borrar, configured } = require('../cloudinary');
const { recorrerCampos } = require('../../form/motor');

const router = express.Router();
router.use(requireAuth);
router.param('id', require('../access').requireDiagnosticoVisible);

const esImagenOPdf = (f) => /^(image\/|application\/pdf)/.test(f.mimetype);
// Los navegadores suelen mandar los KMZ/KML sin tipo o como octet-stream,
// así que se valida por extensión y no por tipo MIME.
const esKmzOKml = (f) => /\.(kmz|kml)$/i.test(f.originalname || '');

// Un guion por cada mayúscula: analisisAguaArchivo -> analisis-agua-archivo
const aRuta = (k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

const DOCUMENTOS = [];
recorrerCampos({}, (campo) => {
  if (campo.tipo === 'archivo') {
    DOCUMENTOS.push({
      ruta: aRuta(campo.k), campo: campo.k, prefijo: aRuta(campo.k), anidado: null,
      valido: campo.acepta === 'kmz' ? esKmzOKml : esImagenOPdf,
      error: campo.acepta === 'kmz' ? 'Solo se permiten archivos KMZ o KML' : 'Solo se permiten imágenes o PDF'
    });
  }
  if (campo.tipo === 'contorno') {
    // El contorno guarda { archivo, puntos }: el KMZ va en la clave "archivo".
    DOCUMENTOS.push({
      ruta: aRuta(campo.k) + '-kmz', campo: campo.k, prefijo: aRuta(campo.k), anidado: 'archivo',
      valido: esKmzOKml, error: 'Solo se permiten archivos KMZ o KML'
    });
  }
}, { soloVisibles: false });

async function puedeEditar(id, req) {
  const { rows } = await db.query('SELECT doc_status FROM diagnosticos WHERE id = $1', [id]);
  if (!rows[0]) return false;
  return req.user.role === 'tecnico' && rows[0].doc_status === 'borrador';
}

const leer = (data, doc) => (doc.anidado ? (data[doc.campo] || {})[doc.anidado] : data[doc.campo]);
// Escribe SOLO el campo del adjunto, en una sola operación. La subida tarda
// unos segundos: si se regrabara todo "data" con lo leído al principio, se
// pisaría lo que el técnico cargó mientras tanto.
async function escribir(id, doc, valor) {
  const base = doc.anidado
    ? `CASE WHEN jsonb_typeof(data->$2::text) = 'object' THEN data ELSE jsonb_set(data, ARRAY[$2::text], '{"puntos":[]}'::jsonb) END`
    : 'data';
  const ruta = doc.anidado ? 'ARRAY[$2::text, $4::text]' : 'ARRAY[$2::text]';
  const params = [id, doc.campo, JSON.stringify(valor)];
  if (doc.anidado) params.push(doc.anidado);
  await db.query(`UPDATE diagnosticos SET data = jsonb_set(${base}, ${ruta}, $3::jsonb), updated_at = now() WHERE id = $1`, params);
}

for (const doc of DOCUMENTOS) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (req, file, cb) => (doc.valido(file) ? cb(null, true) : cb(new Error(doc.error)))
  });

  router.post(`/:id/${doc.ruta}`, (req, res, next) => {
    upload.single('archivo')(req, res, async (err) => {
      if (err) return res.status(400).json({ error: err.message });
      try {
        if (!configured()) return res.status(500).json({ error: 'El almacenamiento de archivos no está configurado (falta CLOUDINARY_URL).' });
        const { id } = req.params;
        if (!(await puedeEditar(id, req))) return res.status(403).json({ error: 'El diagnóstico está bloqueado para edición.' });
        if (!req.file) return res.status(400).json({ error: 'Falta el archivo' });

        const { rows } = await db.query('SELECT data FROM diagnosticos WHERE id = $1', [id]);
        if (!rows[0]) return res.status(404).json({ error: 'No encontrado' });

        const prev = leer(rows[0].data, doc);
        if (prev && prev.filename) borrar(prev.filename).catch(() => {});

        const esImagen = /^image\//.test(req.file.mimetype);
        const ext = esImagen ? '' : (path.extname(req.file.originalname) || '.pdf');
        const subida = await subirBuffer(req.file.buffer, {
          folder: `ganaderia-app/${id}`, publicId: `${doc.prefijo}-${Date.now()}${ext}`, mimetype: req.file.mimetype
        });
        const archivo = { filename: subida.public_id, originalName: req.file.originalname, mimetype: req.file.mimetype, url: subida.secure_url };
        await escribir(id, doc, archivo);
        res.status(201).json({ ok: true, archivo });
      } catch (e) { next(e); }
    });
  });

  router.delete(`/:id/${doc.ruta}`, async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!(await puedeEditar(id, req))) return res.status(403).json({ error: 'El diagnóstico está bloqueado para edición.' });
      const { rows } = await db.query('SELECT data FROM diagnosticos WHERE id = $1', [id]);
      if (!rows[0]) return res.status(404).json({ error: 'No encontrado' });
      const prev = leer(rows[0].data, doc);
      if (prev && prev.filename) borrar(prev.filename).catch(() => {});
      await escribir(id, doc, null);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
}

module.exports = router;
module.exports.DOCUMENTOS = DOCUMENTOS;
