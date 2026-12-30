// Borrador de la Conformidad Técnica, armado automáticamente a partir de los
// datos del diagnóstico. El técnico de CFI lo edita antes de firmar.
const { SOLAPAS } = require('../form/definicion');
const motor = require('../form/motor');

const v = (x) => (motor.has(x) ? String(x).trim() : null);

function generateConformidadDraft(d, validacion) {
  const L = [];
  const quien = [v(d.productor), v(d.establecimiento) && `establecimiento "${d.establecimiento}"`].filter(Boolean).join(', ');
  const donde = [v(d.deptoLocalidad), v(d.provincia)].filter(Boolean).join(', ');

  L.push('CONFORMIDAD TÉCNICA');
  L.push('');
  L.push(`Se analizó el Diagnóstico de Ganadería Sostenible correspondiente a ${quien || 's/d'}${donde ? `, ubicado en ${donde}` : ''}.`);
  L.push('');

  L.push('1. CARACTERIZACIÓN DEL ESTABLECIMIENTO');
  const sup = [];
  if (v(d.superficieTotal)) sup.push(`${d.superficieTotal} ha de superficie total`);
  if (v(d.superficieGanadera)) sup.push(`${d.superficieGanadera} ha de superficie ganadera`);
  if (sup.length) L.push(`El establecimiento cuenta con ${sup.join(' y ')}.`);
  if (v(d.ecorregion)) L.push(`Se ubica en la ecorregión ${d.ecorregion}${v(d.precipitacion) ? `, con una precipitación media anual de ${d.precipitacion} mm` : ''}.`);
  if (v(d.monteNativo)) L.push(d.monteNativo === 'Sí' ? 'El predio incluye monte nativo, por lo que aplica el marco de la Ley 26.331 de Bosques Nativos.' : 'El predio no incluye monte nativo.');
  L.push('');

  L.push('2. SISTEMA PRODUCTIVO');
  if ((d.actividad || []).length) L.push(`Actividad: ${d.actividad.join(', ')}.`);
  const ev = motor.valorCalculado(d, 'evTotales'), carga = motor.valorCalculado(d, 'cargaAnimal');
  if (ev) L.push(`El rodeo representa ${ev} equivalentes vaca${carga ? `, con una carga de ${carga} EV/ha sobre la superficie ganadera` : ''}.`);
  if (v(d.pctPrenez)) L.push(`Preñez del último año: ${d.pctPrenez}%.`);
  if (v(d.pctDestete)) L.push(`Destete del último año: ${d.pctDestete}%.`);
  if (v(d.sistemaPastoreo)) L.push(`Sistema de pastoreo: ${d.sistemaPastoreo}.`);
  if (v(d.disponibilidadSeca)) L.push(`Disponibilidad de agua en época seca: ${d.disponibilidadSeca.toLowerCase()}.`);
  L.push('');

  L.push('3. PROPUESTA DE MEJORA');
  L.push(v(d.descripcionMejora) || '(a completar)');
  L.push('');

  const avisos = (validacion && validacion.avisos) || [];
  if (avisos.length) {
    L.push('4. OBSERVACIONES DEL ANÁLISIS TÉCNICO');
    avisos.forEach((a) => L.push(a.destacar ? `ATENCIÓN: ${a.texto}` : `- ${a.texto}`));
    L.push('');
  }

  L.push(`${avisos.length ? 5 : 4}. CONCLUSIÓN`);
  L.push('Se considera que el diagnóstico reúne la información técnica necesaria y se emite la presente Conformidad Técnica.');
  return L.join('\n');
}

module.exports = { generateConformidadDraft };
