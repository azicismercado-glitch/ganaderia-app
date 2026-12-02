// Pendientes de seguridad que quedaron abiertos en la app de riego, resueltos
// acá desde el arranque (ver sección 3 del encargo).
const crypto = require('crypto');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

// 1) Huella del contenido firmado con SHA-256 (antes: función propia de 8 bytes).
function huella(contenido) {
  return crypto.createHash('sha256').update(contenido).digest('hex');
}

// 2) Cabeceras de seguridad.
//
//    script-src 'self' y script-src-attr 'none': no se ejecuta NADA de
//    JavaScript escrito dentro del HTML, ni en etiquetas <script> sueltas ni
//    en atributos onclick/oninput. Toda la pantalla pasa por un despachador
//    de eventos (ver form/render.js). Es la segunda defensa contra XSS,
//    arriba del escapado que hace escH().
const DIRECTIVAS = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  scriptSrcAttr: ["'none'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'https://fonts.gstatic.com', 'data:'],
  imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"]
};

function cabeceras() {
  return helmet({
    contentSecurityPolicy: { directives: DIRECTIVAS },
    crossOriginEmbedderPolicy: false
  });
}

//    El formulario sin conexión es un archivo ÚNICO: lleva su JavaScript
//    adentro porque tiene que funcionar en el celular sin servidor. Solo esa
//    ruta permite <script> en línea; los atributos onclick siguen prohibidos
//    también ahí.
function cabecerasOffline() {
  return helmet({
    contentSecurityPolicy: {
      directives: Object.assign({}, DIRECTIVAS, { scriptSrc: ["'self'", "'unsafe-inline'"] })
    },
    crossOriginEmbedderPolicy: false
  });
}

// 3) Límite de intentos de login y de firma (antes: sin límite).
const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Esperá 15 minutos y volvé a probar.' }
});
const limiteFirma = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de firma. Esperá unos minutos.' }
});

// 4) CORS cerrado: solo el propio dominio de la app y los orígenes que se
//    declaren en ORIGENES_PERMITIDOS. (Antes, en la app de riego, estaba
//    abierto a cualquier origen.)
//
//    El navegador manda la cabecera Origin incluso en pedidos de la propia
//    página (por ejemplo, un POST con JSON), así que hay que aceptar el
//    mismo host explícitamente o la app se bloquea a sí misma.
function corsOpciones() {
  const permitidos = String(process.env.ORIGENES_PERMITIDOS || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  return (req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, { origin: true, credentials: true }); // mismo origen / curl
    let mismoHost = false;
    try { mismoHost = new URL(origin).host === req.headers.host; } catch (e) { mismoHost = false; }
    if (mismoHost || permitidos.includes(origin)) return cb(null, { origin: true, credentials: true });
    cb(null, { origin: false });
  };
}

module.exports = { huella, cabeceras, cabecerasOffline, limiteLogin, limiteFirma, corsOpciones };
