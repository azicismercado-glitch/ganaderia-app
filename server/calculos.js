// Valores calculados (EV, carga, ISE, avisos) tal como estaban cuando firmó el
// técnico.
//
// No forman parte de "data": se calculan al mostrarlos. Sin esto, corregir un
// coeficiente cambiaría los números de un diagnóstico ya firmado. Se guardan
// junto a la firma del técnico, fuera del contenido firmado; si la provincia
// devuelve el diagnóstico esa firma se borra y todo vuelve a calcularse.
const db = require('./db');
const motor = require('../form/motor');

// La columna se agrega sola, para no depender de correr la migración a mano.
let esquema = null;
function ensureSchema() {
  if (!esquema) {
    esquema = db.query('ALTER TABLE signatures ADD COLUMN IF NOT EXISTS calculos JSONB')
      .catch((e) => { esquema = null; throw e; });
  }
  return esquema;
}

async function guardarCalculos(diagId, data, nFotos) {
  await ensureSchema();
  const calculos = { ...motor.calcular(data), avisos: motor.validar(data, nFotos).avisos };
  await db.query(`UPDATE signatures SET calculos = $1 WHERE diagnostico_id = $2 AND role = 'tecnico'`, [JSON.stringify(calculos), diagId]);
}

// Datos listos para mostrar: normalizados, con los calculados de la firma si
// los hay, y la validación que corresponde.
async function datosParaMostrar(diag, nFotos) {
  await ensureSchema();
  const { rows } = await db.query(`SELECT calculos FROM signatures WHERE diagnostico_id = $1 AND role = 'tecnico'`, [diag.id]);
  return armarDatos(diag, rows[0] && rows[0].calculos, nFotos);
}
function armarDatos(diag, calculosFirma, nFotos) {
  const calculos = (diag.doc_status !== 'borrador' && calculosFirma) || null;
  const data = motor.congelar(motor.normalizar(diag.data), calculos);
  const validacion = motor.validar(data, nFotos);
  if (calculos) validacion.avisos = calculos.avisos;
  return { data, calculos, validacion };
}

module.exports = { ensureSchema, guardarCalculos, datosParaMostrar, armarDatos };
