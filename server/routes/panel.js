// Panel de seguimiento del programa: una fila por diagnóstico con lo esencial,
// y la misma información en Excel. Solo para quienes ven todas las provincias.
const express = require('express');
const ExcelJS = require('exceljs');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { STAGES, STAGE_LABELS } = require('../constants');
const { armarDatos, ensureSchema } = require('../calculos');
const motor = require('../../form/motor');
const { UMBRALES_PROVINCIA } = require('../../form/parametros');
const { cabezasTotales } = require('../../form/definicion');

const router = express.Router();
router.use(requireAuth, requireRole('cfi', 'lector'));

const num = (v) => { const x = String(v ?? '').trim(); return x === '' || Number.isNaN(Number(x)) ? null : Number(x); };

function fila(d) {
  const { data, validacion } = armarDatos(d, d.calculos, d.n_fotos);
  const montos = (data.inversiones || []).map((i) => num(i && i.monto)).filter((m) => m !== null);
  const inversion = montos.length ? montos.reduce((a, b) => a + b, 0) : null;
  const pctPedido = num(data.financiamientoSolicitado);
  // Sin umbrales para la provincia no hay rojos que contar: va null, no 0.
  const conUmbrales = !!UMBRALES_PROVINCIA[data.provincia];
  return {
    id: d.id,
    establecimiento: data.establecimiento || '', productor: data.productor || '', cuit: data.cuit || '',
    provincia: data.provincia || '', deptoLocalidad: data.deptoLocalidad || '',
    etapa: d.doc_status, etapaLabel: STAGE_LABELS[d.doc_status], devuelto: !!d.rejection,
    completo: motor.completeness(data, d.n_fotos).pct,
    superficieTotal: num(data.superficieTotal), superficieGanadera: num(data.superficieGanadera),
    vacas: num((data.existencias || {}).Vacas), cabezas: cabezasTotales(data) || null,
    ev: num(motor.valorCalculado(data, 'evTotales')), carga: num(motor.valorCalculado(data, 'cargaAnimal')),
    inversion, pctPedido,
    pedido: inversion !== null && pctPedido !== null ? Math.round((inversion * pctPedido) / 100) : null,
    rojos: conUmbrales ? motor.semaforos(data).filter((s) => s.color === 'rojo').map((s) => `${s.label}: ${s.valor}`) : null,
    alertas: validacion.avisos.filter((a) => a.destacar).map((a) => a.texto.replace(/ Queda destacado en el PDF.*$/, '')),
    tecnico: d.tecnico || '', creado: d.created_at, actualizado: d.updated_at
  };
}

async function filas(ids) {
  await ensureSchema();
  const { rows } = await db.query(
    `SELECT d.*, cu.nombre AS tecnico, s.calculos,
            (SELECT count(*)::int FROM fotos f WHERE f.diagnostico_id = d.id) AS n_fotos
     FROM diagnosticos d
     LEFT JOIN users cu ON cu.id = d.created_by
     LEFT JOIN signatures s ON s.diagnostico_id = d.id AND s.role = 'tecnico'
     WHERE $1::int[] IS NULL OR d.id = ANY($1::int[])
     ORDER BY d.updated_at DESC`,
    [ids || null]
  );
  return rows.map(fila);
}

router.get('/', async (req, res, next) => {
  try { res.json(await filas()); } catch (e) { next(e); }
});

const COLUMNAS = [
  ['N°', 'id', 7], ['Establecimiento', 'establecimiento', 28], ['Productor', 'productor', 28], ['CUIT', 'cuit', 16],
  ['Provincia', 'provincia', 18], ['Departamento / localidad', 'deptoLocalidad', 24], ['Etapa', 'etapaLabel', 22],
  ['Devuelto', (f) => (f.devuelto ? 'Sí' : 'No'), 10], ['% completo', 'completo', 11],
  ['Superficie total (ha)', 'superficieTotal', 14, '#,##0'], ['Superficie ganadera (ha)', 'superficieGanadera', 14, '#,##0'],
  ['Vacas', 'vacas', 10, '#,##0'], ['Cabezas totales', 'cabezas', 11, '#,##0'], ['Equivalentes vaca', 'ev', 12, '#,##0.0'],
  ['Carga (EV/ha ganadera)', 'carga', 13, '0.00'],
  ['Inversión propuesta (ARS)', 'inversion', 18, '#,##0'], ['Financiamiento pedido (%)', 'pctPedido', 15],
  ['Monto pedido (ARS)', 'pedido', 18, '#,##0'],
  ['Datos en rojo', (f) => (f.rojos ? f.rojos.length : 'Sin umbrales'), 13], ['Cuáles en rojo', (f) => (f.rojos || []).join('; '), 45],
  ['Alertas', (f) => f.alertas.length, 9], ['Cuáles alertas', (f) => f.alertas.join(' '), 45],
  ['Técnico', 'tecnico', 28], ['Creado', (f) => new Date(f.creado), 12, 'dd/mm/yyyy'], ['Última actualización', (f) => new Date(f.actualizado), 14, 'dd/mm/yyyy']
];
const AZUL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C2443' } };
function encabezado(hoja) {
  const f = hoja.getRow(1);
  f.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  f.fill = AZUL;
  f.alignment = { wrapText: true, vertical: 'middle' };
  hoja.views = [{ state: 'frozen', ySplit: 1, xSplit: hoja.name === 'Diagnósticos' ? 2 : 1 }];
}

// Recibe los números de los diagnósticos que están en pantalla, así el Excel
// trae exactamente lo filtrado.
router.post('/excel', async (req, res, next) => {
  try {
    const ids = req.body && req.body.ids;
    if (!Array.isArray(ids) || !ids.length || !ids.every(Number.isInteger)) return res.status(400).json({ error: 'No hay diagnósticos para exportar.' });
    const datos = await filas(ids);
    const libro = new ExcelJS.Workbook();

    const hoja = libro.addWorksheet('Diagnósticos');
    hoja.columns = COLUMNAS.map(([header, , width, numFmt]) => ({ header, width, style: numFmt ? { numFmt } : {} }));
    datos.forEach((f) => hoja.addRow(COLUMNAS.map(([, campo]) => (typeof campo === 'function' ? campo(f) : f[campo]))));
    encabezado(hoja);
    hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNAS.length } };

    const resumen = libro.addWorksheet('Por provincia');
    resumen.columns = [{ header: 'Provincia', width: 24 }, ...STAGES.map((s) => ({ header: STAGE_LABELS[s], width: 20 })),
      { header: 'Total', width: 10 }, { header: 'Superficie total (ha)', width: 20, style: { numFmt: '#,##0' } },
      { header: 'Monto pedido (ARS)', width: 20, style: { numFmt: '#,##0' } }];
    const renglon = (nombre, g) => resumen.addRow([nombre, ...STAGES.map((s) => g.filter((f) => f.etapa === s).length), g.length,
      g.reduce((a, f) => a + (f.superficieTotal || 0), 0), g.some((f) => f.pedido !== null) ? g.reduce((a, f) => a + (f.pedido || 0), 0) : null]);
    [...new Set(datos.map((f) => f.provincia))].sort((a, b) => a.localeCompare(b, 'es'))
      .forEach((p) => renglon(p || 'Sin provincia', datos.filter((f) => f.provincia === p)));
    renglon('Total', datos).font = { bold: true };
    encabezado(resumen);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="panel-ganaderia.xlsx"');
    res.send(Buffer.from(await libro.xlsx.writeBuffer()));
  } catch (e) { next(e); }
});

module.exports = router;
