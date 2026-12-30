// Levanta un PostgreSQL descartable, aplica el esquema, crea usuarios de
// prueba con contraseñas conocidas y arranca el servidor. Solo para probar en
// la máquina de desarrollo — nunca en producción.
const fs = require('fs');
const path = require('path');
const os = require('os');
const EmbeddedPostgres = require('embedded-postgres').default || require('embedded-postgres');

const DIR = path.join(os.tmpdir(), 'ganaderia-pg-' + process.pid);
const PUERTO = Number(process.env.PORT || 3000);
const PUERTO_PG = Number(process.env.PG_PORT || 55432);

const USUARIOS = [
  ['tecnico.salta', 'tecnico', 'Técnico de campo (Salta)', 'Técnico de campo', 'Salta', 'tecnico@prueba.local'],
  ['provincia.salta', 'provincia', 'Responsable provincial (Salta)', 'Responsable provincial', 'Salta', 'provincia@prueba.local'],
  ['cfi', 'cfi', 'Técnico CFI', 'Técnico CFI', null, 'cfi@prueba.local']
];
const CLAVE = 'prueba1234';

async function main() {
  const pg = new EmbeddedPostgres({ databaseDir: DIR, user: 'postgres', password: 'postgres', port: PUERTO_PG, persistent: false });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('ganaderia');
  console.log('PostgreSQL de prueba levantado en el puerto ' + PUERTO_PG);

  process.env.DATABASE_URL = `postgres://postgres:postgres@localhost:${PUERTO_PG}/ganaderia`;
  process.env.JWT_SECRET = 'prueba-local-no-usar-en-produccion';
  process.env.NODE_ENV = 'test';

  const db = require('../server/db');
  await db.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash(CLAVE, 10);
  for (const [u, rol, nombre, label, prov, mail] of USUARIOS) {
    await db.query(
      `INSERT INTO users (username,password_hash,role,nombre,rol_label,email,provincia,must_change_password)
       VALUES ($1,$2,$3,$4,$5,$6,$7,false) ON CONFLICT (username) DO NOTHING`,
      [u, hash, rol, nombre, label, mail, prov]
    );
  }
  console.log(`Usuarios de prueba: ${USUARIOS.map((u) => u[0]).join(', ')} — contraseña: ${CLAVE}`);

  const app = require('../server/index');
  await require('../server/routes/seguimiento').ensureSchema();
  const server = app.listen(PUERTO, () => console.log('App de prueba en http://localhost:' + PUERTO));

  const limpiar = async () => {
    server.close();
    await pg.stop().catch(() => {});
    fs.rmSync(DIR, { recursive: true, force: true });
    process.exit(0);
  };
  process.on('SIGINT', limpiar);
  process.on('SIGTERM', limpiar);
}
main().catch((e) => { console.error(e); process.exit(1); });
