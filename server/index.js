require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const { cabeceras, cabecerasOffline, corsOpciones } = require('./seguridad');
const { bundle } = require('./formBundle');
const { htmlOffline } = require('./offline');

const app = express();

if (!process.env.JWT_SECRET) {
  console.error('Falta JWT_SECRET en el .env — la app no arranca sin eso.');
  process.exit(1);
}

// Detrás del proxy de Render/Azure, la IP del usuario viene en una cabecera.
app.set('trust proxy', Number(process.env.TRUST_PROXY || (process.env.NODE_ENV === 'production' ? 1 : 0)));

app.use(cabeceras());
app.use(cors(corsOpciones()));
// La importación va antes: trae fotos y adjuntos embebidos, así que lee el
// cuerpo con su propio límite, y recién después de validar la sesión.
app.use('/api/diagnosticos', require('./routes/importar'));
app.use(express.json({ limit: '20mb' }));

// La definición del formulario, servida como script para el navegador.
app.get('/form-bundle.js', (req, res) => {
  res.type('application/javascript').set('Cache-Control', 'no-cache').send(bundle());
});

// El formulario sin conexión se arma en el momento a partir de la misma
// definición, así nunca queda desincronizado con la app.
app.get('/offline/diagnostico-offline.html', cabecerasOffline(), (req, res) => {
  res.type('html').set('Cache-Control', 'no-cache').send(htmlOffline());
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/diagnosticos', require('./routes/diagnosticos'));
app.use('/api/diagnosticos', require('./routes/fotos'));
app.use('/api/diagnosticos', require('./routes/documentos'));
app.use('/api/diagnosticos', require('./routes/seguimiento').router);
app.use('/api/panel', require('./routes/panel'));
app.use('/api/emails', require('./routes/emails'));

// no-cache: el navegador revalida en cada carga, así los cambios se ven en el
// celular sin tener que forzar la recarga.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache')
}));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'El archivo es demasiado grande para importarlo. Probá quitando algún adjunto pesado.' });
  }
  console.error(err);
  res.status(500).json({ error: err.message || 'Error interno del servidor' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  require('./calculos').ensureSchema()
    .catch((e) => console.error('No se pudo preparar la columna de calculados:', e.message));
  require('./routes/seguimiento').ensureSchema()
    .catch((e) => console.error('No se pudo crear la tabla de seguimiento:', e.message));
  app.listen(PORT, () => console.log(`Diagnóstico de Ganadería Sostenible escuchando en http://localhost:${PORT}`));
}

module.exports = app;
