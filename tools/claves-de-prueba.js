// Pone una contraseña simple y conocida a todos los usuarios, para poder
// probar la app sin andar copiando claves al azar de la terminal.
//
//   npm run claves-prueba                -> pone "prueba1234"
//   npm run claves-prueba -- miclave123  -> pone la que vos quieras
//
// SOLO PARA PROBAR. Se niega a correr con NODE_ENV=production, así que no
// puede usarse por accidente sobre la app publicada. Antes de publicar hay
// que correr "npm run seed", que genera claves al azar y obliga a cambiarlas
// en el primer ingreso.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('../server/db');

const CLAVE = process.argv[2] || 'prueba1234';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('\nNO. Esto es solo para probar y la app está en modo producción.');
    console.error('Para crear usuarios de verdad: npm run seed\n');
    process.exit(1);
  }

  const { rows } = await pool.query('SELECT username, nombre, rol_label FROM users ORDER BY id');
  if (!rows.length) {
    console.error('\nNo hay usuarios en la base. Corré primero: npm run seed\n');
    process.exit(1);
  }

  const hash = await bcrypt.hash(CLAVE, 12);
  await pool.query('UPDATE users SET password_hash = $1, must_change_password = false', [hash]);

  console.log('\n  ATENCIÓN: contraseñas de prueba. No usar en la app publicada.\n');
  console.log(`  Todos los usuarios quedaron con la contraseña:  ${CLAVE}\n`);
  rows.forEach((u) => console.log(`    ${u.username.padEnd(18)} ${u.rol_label}`));
  console.log('\n  Para volver a contraseñas seguras: npm run seed\n');
  await pool.end();
}

main().catch((e) => { console.error('Error:', e.message); process.exit(1); });
