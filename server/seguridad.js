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

// 3) Límite de intentos de login, cambio de clave y firma (antes: sin límite).
//
//    Cuenta solo los intentos FALLIDOS, y por persona. Detrás de Render o
//    Azure muchos usuarios llegan con la misma IP: contando por IP, diez
//    ingresos correctos de gente distinta dejaban afuera a todos los demás.
const ipCliente = (req) => String(req.ip || '').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1'); // Azure agrega el puerto
const limite = (minutos, intentos, clave, error) => rateLimit({
  windowMs: minutos * 60 * 1000,
  limit: intentos,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: clave,
  message: { error }
});
const limiteLogin = limite(15, 10,
  (req) => `${ipCliente(req)}|${String((req.body && req.body.username) || '').trim().toLowerCase()}`,
  'Demasiados intentos fallidos con ese usuario. Esperá 15 minutos y volvé a probar.');
// Estas dos van después de la autenticación, así que hay usuario.
const limiteClave = limite(15, 10, (req) => `u${req.user.id}`, 'Demasiados intentos fallidos. Esperá 15 minutos y volvé a probar.');
const limiteFirma = limite(10, 30, (req) => `u${req.user.id}`, 'Demasiados intentos de firma fallidos. Esperá unos minutos.');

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

module.exports = { huella, cabeceras, cabecerasOffline, limiteLogin, limiteClave, limiteFirma, corsOpciones };
