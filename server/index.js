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

app.use(cabeceras());
app.use(cors(corsOpciones()));
// 20mb: el import de un diagnóstico cargado sin conexión puede traer varias
// fotos embebidas en base64.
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
app.use('/api/diagnosticos', require('./routes/importar'));
app.use('/api/diagnosticos', require('./routes/diagnosticos'));
app.use('/api/diagnosticos', require('./routes/fotos'));
app.use('/api/diagnosticos', require('./routes/documentos'));
app.use('/api/diagnosticos', require('./routes/seguimiento').router);
app.use('/api/emails', require('./routes/emails'));

// no-cache: el navegador revalida en cada carga, así los cambios se ven en el
// celular sin tener que forzar la recarga.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache')
}));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Error interno del servidor' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  require('./routes/seguimiento').ensureSchema()
    .catch((e) => console.error('No se pudo crear la tabla de seguimiento:', e.message));
  app.listen(PORT, () => console.log(`Diagnóstico de Ganadería Sostenible escuchando en http://localhost:${PORT}`));
}

module.exports = app;
