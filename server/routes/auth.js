const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, requireSesion } = require('../auth');
const { limiteLogin, limiteClave } = require('../seguridad');

const router = express.Router();

// Reglas mínimas para una contraseña nueva.
function validarClave(clave) {
  if (!clave || clave.length < 10) return 'La contraseña nueva tiene que tener al menos 10 caracteres.';
  if (!/[a-zA-Z]/.test(clave) || !/\d/.test(clave)) return 'La contraseña nueva tiene que combinar letras y números.';
  return null;
}

const publico = (u) => ({
  id: u.id, username: u.username, role: u.role, nombre: u.nombre,
  rolLabel: u.rol_label, email: u.email, debeCambiarClave: u.must_change_password
});

router.post('/login', limiteLogin, async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Falta usuario o contraseña' });
  const { rows } = await db.query('SELECT * FROM users WHERE username = $1', [username]);
  const user = rows[0];
  // Mismo mensaje en los dos casos: no se revela si el usuario existe.
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }
  res.json({ token: signToken(user), user: publico(user) });
});

// Cambio de contraseña (obligatorio en el primer ingreso).
router.post('/cambiar-clave', requireSesion, limiteClave, async (req, res) => {
  const { claveActual, claveNueva } = req.body || {};
  const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const user = rows[0];
  if (!user) return res.status(401).json({ error: 'Sesión inválida' });
  if (!claveActual || !(await bcrypt.compare(claveActual, user.password_hash))) {
    return res.status(401).json({ error: 'La contraseña actual no es correcta.' });
  }
  const problema = validarClave(claveNueva);
  if (problema) return res.status(400).json({ error: problema });
  if (await bcrypt.compare(claveNueva, user.password_hash)) {
    return res.status(400).json({ error: 'La contraseña nueva tiene que ser distinta de la actual.' });
  }
  const hash = await bcrypt.hash(claveNueva, 12);
  await db.query('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [hash, user.id]);
  const { rows: r2 } = await db.query('SELECT * FROM users WHERE id = $1', [user.id]);
  res.json({ ok: true, token: signToken(r2[0]), user: publico(r2[0]) });
});

router.get('/me', requireSesion, async (req, res) => {
  const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!rows[0]) return res.status(401).json({ error: 'Sesión inválida' });
  res.json({ user: publico(rows[0]) });
});

module.exports = router;
