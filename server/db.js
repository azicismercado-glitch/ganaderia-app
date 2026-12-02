require('dotenv').config();
const { Pool } = require('pg');

// Neon, Render y la mayoría de los PostgreSQL alojados exigen SSL; un
// PostgreSQL local no lo tiene. Decidirlo por NODE_ENV (como hacía la app de
// riego) falla cuando se prueba contra Neon sin NODE_ENV=production, así que
// se decide por la dirección de la base:
//   - localhost / 127.0.0.1  -> sin SSL
//   - cualquier otra         -> con SSL
// DB_SSL=on|off fuerza el valor cuando haga falta.
function configSSL(url) {
  const forzado = String(process.env.DB_SSL || '').toLowerCase();
  if (forzado === 'off' || forzado === 'false') return false;
  if (forzado === 'on' || forzado === 'true') return { rejectUnauthorized: false };
  if (!url) return false;
  let host = '';
  try { host = new URL(url).hostname; } catch (e) { host = ''; }
  const local = ['localhost', '127.0.0.1', '::1', ''].includes(host);
  return local ? false : { rejectUnauthorized: false };
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: configSSL(process.env.DATABASE_URL)
});

pool.on('error', (err) => {
  console.error('Error inesperado en el pool de Postgres', err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
  configSSL
};
