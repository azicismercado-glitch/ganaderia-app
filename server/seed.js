// Usuarios de prueba. A diferencia de la app de riego, NO quedan contraseñas
// fijas: a cada usuario se le genera una contraseña al azar que se imprime una
// sola vez por consola, y el usuario tiene que cambiarla en el primer ingreso
// (users.must_change_password).
require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('./db');

const USERS = [
  { username: 'tecnico.cba', role: 'tecnico', nombre: 'Técnico de campo (Córdoba)', rol_label: 'Técnico de campo', email: '', provincia: 'Córdoba' },
  { username: 'tecnico.salta', role: 'tecnico', nombre: 'Técnico de campo (Salta)', rol_label: 'Técnico de campo', email: '', provincia: 'Salta' },
  { username: 'provincia.cba', role: 'provincia', nombre: 'Responsable provincial (Córdoba)', rol_label: 'Responsable provincial', email: '', provincia: 'Córdoba' },
  { username: 'provincia.salta', role: 'provincia', nombre: 'Responsable provincial (Salta)', rol_label: 'Responsable provincial', email: '', provincia: 'Salta' },
  { username: 'cfi', role: 'cfi', nombre: 'Técnico CFI', rol_label: 'Técnico CFI', email: '', provincia: null },
  { username: 'lector', role: 'lector', nombre: 'Solo lectura', rol_label: 'Solo lectura', email: '', provincia: null }
];

const claveAlAzar = () => crypto.randomBytes(9).toString('base64url');

async function seed() {
  console.log('\nContraseñas generadas (se muestran UNA sola vez — anotalas):\n');
  for (const u of USERS) {
    const clave = claveAlAzar();
    const hash = await bcrypt.hash(clave, 12);
    await pool.query(
      `INSERT INTO users (username, password_hash, role, nombre, rol_label, email, provincia, must_change_password)
       VALUES ($1,$2,$3,$4,$5,$6,$7,true)
       ON CONFLICT (username) DO UPDATE SET
         password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, nombre = EXCLUDED.nombre,
         rol_label = EXCLUDED.rol_label, provincia = EXCLUDED.provincia, must_change_password = true`,
      [u.username, hash, u.role, u.nombre, u.rol_label, u.email, u.provincia]
    );
    console.log(`  ${u.username.padEnd(18)} ${clave}`);
  }
  console.log('\nTodos tienen que cambiar la contraseña en el primer ingreso.\n');
  await pool.end();
}

seed().catch((e) => { console.error('Error al crear usuarios:', e); process.exit(1); });
