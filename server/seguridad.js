// Pendientes de seguridad que quedaron abiertos en la app de riego, resueltos
// acá desde el arranque (ver sección 3 del encargo).
const crypto = require('crypto');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

// 1) Huella del contenido firmado con SHA-256 (antes: función propia de 8 bytes).
function huella(contenido) {
  return crypto.createHash('sha256').update(contenido).digest('hex');
}

// 2) Cabeceras de seguridad. CSP propia: la app no usa eval y solo trae el
//    tipo de letra y los iconos desde los CDN declarados.
function cabeceras() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        // La pantalla se dibuja con onclick/oninput dentro del HTML (patrón
        // heredado de la app de riego), que helmet bloquea por defecto. Se
        // permite acá, pero la defensa real contra XSS es escH(): todo lo que
        // entra al HTML se escapa. PENDIENTE: pasar a manejadores delegados
        // (data-accion + un solo listener) y volver a poner 'none'.
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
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

module.exports = { huella, cabeceras, limiteLogin, limiteFirma, corsOpciones };
