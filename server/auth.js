const jwt = require('jsonwebtoken');
const db = require('./db');

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, nombre: user.nombre, rolLabel: user.rol_label, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

// Sesión válida, aunque el usuario todavía deba cambiar la contraseña inicial.
// Solo para las rutas que le permiten cambiarla.
function requireSesion(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No autenticado' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
  } catch (e) {
    return res.status(401).json({ error: 'Sesión inválida o expirada' });
  }
  next();
}

// Para todo lo demás: el cambio de contraseña obligatorio se controla acá, en
// el servidor. Se lee de la base en cada pedido (no del token), así vale de
// inmediato también para las sesiones que ya estaban abiertas.
function requireAuth(req, res, next) {
  requireSesion(req, res, async () => {
    try {
      const { rows } = await db.query('SELECT must_change_password FROM users WHERE id = $1', [req.user.id]);
      if (!rows[0]) return res.status(401).json({ error: 'Sesión inválida o expirada' });
      if (rows[0].must_change_password) {
        return res.status(403).json({ error: 'Tenés que cambiar la contraseña inicial antes de seguir.', codigo: 'CAMBIAR_CLAVE' });
      }
      next();
    } catch (e) { next(e); }
  });
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'No tenés permiso para esta acción' });
    }
    next();
  };
}

module.exports = { signToken, requireSesion, requireAuth, requireRole };
