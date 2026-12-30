// ============================================================================
// MOTOR — lee la definición y la convierte en: datos vacíos, visibilidad,
// validación para firmar, grado de avance y recorrido para el PDF/Excel.
// ============================================================================
// Todo lo que antes había que escribir a mano en 5 lugares distintos (pantalla,
// offline, PDF, impresión y planilla) sale de acá.
// ============================================================================

const { SOLAPAS, REGLAS } = require('./definicion');
const { INDICADORES_BASE } = require('./parametros');

function has(v) {
  if (v === null || v === undefined) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return Object.values(v).some((x) => has(x));
  return String(v).trim() !== '';
}

// --- visibilidad -----------------------------------------------------------
const visible = (obj, d) => (typeof obj.cuando === 'function' ? !!obj.cuando(d) : true);

function solapasVisibles(d) {
  return SOLAPAS.filter((s) => visible(s, d));
}

// Recorre todos los campos visibles, en orden, agrupados por solapa y grupo.
// fn(campo, grupo, solapa)
function recorrerCampos(d, fn, { soloVisibles = true } = {}) {
  for (const solapa of SOLAPAS) {
    if (soloVisibles && !visible(solapa, d)) continue;
    for (const grupo of solapa.grupos || []) {
      if (soloVisibles && !visible(grupo, d)) continue;
      for (const campo of grupo.campos || []) {
        if (soloVisibles && !visible(campo, d)) continue;
        fn(campo, grupo, solapa);
      }
    }
  }
}

// --- datos vacíos ----------------------------------------------------------
function valorInicial(campo) {
  switch (campo.tipo) {
    case 'multi': return [];
    case 'tablaFija': return {};
    case 'tablaDinamica': return [];
    case 'repetidor': return [];
    case 'indicadores': return [];
    case 'archivo': return null;
    case 'contorno': return { archivo: null, puntos: [] };
    case 'sino': case 'sinoNc': case 'lista': return '';
    case 'calculado': case 'nota': return undefined;
    default: return '';
  }
}

function emptyData() {
  const d = {};
  recorrerCampos({}, (campo) => {
    const v = valorInicial(campo);
    if (v !== undefined) d[campo.k] = v;
    if (campo.otro) d[campo.k + 'OtroDetalle'] = '';
  }, { soloVisibles: false });
  return normalizar(d);
}

// Diagnósticos guardados antes de agregar un campo nuevo no tienen esa clave:
// se completa con el valor inicial para que las solapas no se rompan al abrir.
function normalizar(d) {
  if (!d || typeof d !== 'object') d = {};
  recorrerCampos(d, (campo) => {
    const v = valorInicial(campo);
    if (v === undefined) return;
    if (d[campo.k] === undefined || d[campo.k] === null) d[campo.k] = v;
    if (campo.tipo === 'multi' && !Array.isArray(d[campo.k])) d[campo.k] = d[campo.k] ? [d[campo.k]] : [];
    if ((campo.tipo === 'tablaDinamica' || campo.tipo === 'repetidor') && !Array.isArray(d[campo.k])) d[campo.k] = [];
    if (campo.tipo === 'tablaFija' && typeof d[campo.k] !== 'object') d[campo.k] = {};
    if (campo.tipo === 'contorno' && (typeof d[campo.k] !== 'object' || !d[campo.k])) d[campo.k] = { archivo: null, puntos: [] };
    if (campo.otro && d[campo.k + 'OtroDetalle'] === undefined) d[campo.k + 'OtroDetalle'] = '';
    // La grilla de indicadores se siembra con la lista base, conservando lo
    // ya cargado: así un indicador nuevo aparece en los diagnósticos viejos
    // sin pisar los datos que ya tenían.
    if (campo.tipo === 'indicadores') {
      const previos = Array.isArray(d[campo.k]) ? d[campo.k] : [];
      const base = INDICADORES_BASE.map((b) => {
        const ya = previos.find((x) => x && x.indicador === b.indicador);
        return ya ? Object.assign({ unidad: b.unidad }, ya) : { indicador: b.indicador, unidad: b.unidad, actual: '', proyectada: '', obs: '' };
      });
      // Indicadores cargados a mano que no están en la lista base van al final.
      previos.filter((x) => x && x.indicador && !INDICADORES_BASE.some((b) => b.indicador === x.indicador))
        .forEach((x) => base.push(x));
      d[campo.k] = base;
    }
  }, { soloVisibles: false });
  return d;
}

// Texto visible de una fila de tabla fija (la clave guardada puede ser otra).
const etiquetaFila = (campo, fila) => (campo.etiquetasFilas || {})[fila] || fila;

// --- valor cargado de un campo (incluye calculados) ------------------------
// "item" se pasa cuando el campo vive dentro de un repetidor: así un campo
// calculado puede operar sobre su propio sitio y no sobre todo el formulario.
function valorDe(campo, d, item) {
  if (campo.tipo === 'calculado') {
    const fijos = congelados.get(item || d);
    if (fijos && fijos[campo.k] !== undefined) return fijos[campo.k];
    return campo.calc ? campo.calc(d, item) : '';
  }
  return item ? item[campo.k] : d[campo.k];
}

// --- valores calculados de un diagnóstico firmado -------------------------
// calcular() saca la foto de todos los calculados al firmar; congelar() hace
// que valorDe() devuelva esos y no los que darían las tablas de hoy. Quedan
// asociados al objeto de datos sin escribirle nada adentro.
const congelados = new WeakMap();
const claveSem = (campo) => 'semaforo:' + campo.k;
function calcular(d) {
  const valores = {}, items = {};
  const sacar = (campo, destino, it) => {
    if (campo.tipo === 'calculado') destino[campo.k] = valorDe(campo, d, it);
    if (campo.semaforo) destino[claveSem(campo)] = semaforoDe(campo, d, it);
    return destino;
  };
  recorrerCampos(d, (campo) => {
    sacar(campo, valores);
    if (campo.tipo !== 'repetidor') return;
    const calc = (campo.campos || []).filter((sc) => sc.tipo === 'calculado' || sc.semaforo);
    if (calc.length) items[campo.k] = (d[campo.k] || []).map((it) => calc.reduce((o, sc) => sacar(sc, o, it), {}));
  }, { soloVisibles: false });
  return { valores, items };
}

// --- semáforo por provincia -----------------------------------------------
// { color, provincia, detalle } o null. En un diagnóstico firmado vale el que
// tenía al firmar (y si se firmó antes de que existieran, no tiene).
function semaforoDe(campo, d, item) {
  if (!campo.semaforo) return null;
  const fijos = congelados.get(item || d);
  if (fijos) return fijos[claveSem(campo)] || null;
  return campo.semaforo(d, item);
}
// Para agregar al lado del valor en el resumen y en el PDF.
function marcaSemaforo(campo, d, item) {
  const s = semaforoDe(campo, d, item);
  return s ? ` — ${s.color} (umbral de ${s.provincia})` : '';
}
// Los datos en amarillo o rojo: [{ label, valor, color, provincia, detalle }].
// Los sitios se agrupan por color.
function semaforos(d) {
  const lista = [];
  const agregar = (campo, s, valor) => lista.push({ label: campo.label, valor, color: s.color, provincia: s.provincia, detalle: s.detalle });
  recorrerCampos(d, (campo) => {
    const s = semaforoDe(campo, d);
    if (s && s.color !== 'verde') {
      const v = campo.tipo === 'multi' ? `${d[campo.k].length} meses` : textoDe(campo, d) + (campo.unidad ? ' ' + campo.unidad : '');
      agregar(campo, s, v);
    }
    for (const sub of campo.tipo === 'repetidor' ? campo.campos || [] : []) {
      if (!sub.semaforo) continue;
      const porColor = {};
      (d[campo.k] || []).forEach((it, i) => {
        if (typeof sub.cuando === 'function' && !sub.cuando(d, it)) return;
        const si = semaforoDe(sub, d, it);
        if (!si || si.color === 'verde') return;
        const nombre = it[campo.campoTitulo || 'nombre'] || `${campo.etiquetaItem || 'ítem'} ${i + 1}`;
        (porColor[si.color] = porColor[si.color] || { s: si, sitios: [] }).sitios.push(`${nombre} (${valorDe(sub, d, it)})`);
      });
      Object.values(porColor).forEach((g) => agregar(sub, g.s, g.sitios.join(', ')));
    }
  });
  return lista;
}
const avisosSemaforo = (d) => semaforos(d).map((s) => ({
  texto: `${s.label}: ${s.valor}. Está en ${s.color} según los umbrales de ${s.provincia} (${s.detalle}).`, destacar: false }));
function congelar(d, calculos) {
  if (!calculos) { congelados.delete(d); return d; }
  congelados.set(d, calculos.valores || {});
  Object.entries(calculos.items || {}).forEach(([k, lista]) => lista.forEach((v, i) => {
    if ((d[k] || [])[i]) congelados.set(d[k][i], v);
  }));
  return d;
}
// Las fotos que vive cada ítem de un repetidor (hoy, los sitios de observación):
// [{ campo, i, item, sub, foto }]. Lo usan el PDF, la importación y la app.
function fotosDeItems(d) {
  const lista = [];
  recorrerCampos(d, (campo) => {
    if (campo.tipo !== 'repetidor') return;
    const subs = (campo.campos || []).filter((sc) => sc.tipo === 'foto');
    (Array.isArray(d[campo.k]) ? d[campo.k] : []).forEach((item, i) => subs.forEach((sub) => {
      if (item && item[sub.k]) lista.push({ campo, i, item, sub, foto: item[sub.k] });
    }));
  }, { soloVisibles: false });
  return lista;
}

// Un calculado por su clave (para los textos que no recorren la definición).
function valorCalculado(d, k) {
  let v = '';
  recorrerCampos(d, (campo) => { if (campo.k === k) v = valorDe(campo, d); }, { soloVisibles: false });
  return v;
}

// Un campo obligatorio está "completo" si tiene algo cargado. Para tablas,
// alcanza con una fila con datos.
function campoCompleto(campo, d) {
  const v = valorDe(campo, d);
  if (campo.tipo === 'tablaDinamica' || campo.tipo === 'repetidor') {
    return Array.isArray(v) && v.some((fila) => has(fila));
  }
  if (campo.tipo === 'tablaFija') {
    return v && typeof v === 'object' && Object.values(v).some((x) => has(x));
  }
  if (campo.tipo === 'contorno') return has(v && v.archivo) || (v && (v.puntos || []).length >= 3);
  // Al menos un indicador con la situación actual o la proyectada cargada.
  if (campo.tipo === 'indicadores') return Array.isArray(v) && v.some((i) => has(i.actual) || has(i.proyectada));
  return has(v);
}

// --- validación para firmar -----------------------------------------------
// Devuelve { faltan: [...], errores: [...], avisos: [...] }
function validar(data, fotosCount) {
  const d = normalizar({ ...data });
  const faltan = [];
  recorrerCampos(d, (campo, grupo, solapa) => {
    if (campo.tipo === 'repetidor') {
      if (campo.firma && !campoCompleto(campo, d)) {
        faltan.push(`${campo.label} (solapa ${solapa.titulo})`);
        return;
      }
      // Cada ítem cargado tiene que tener completos SUS campos obligatorios.
      (d[campo.k] || []).forEach((item, i) => {
        const nombre = item[campo.campoTitulo || 'nombre'] || `${campo.etiquetaItem || 'ítem'} ${i + 1}`;
        for (const sub of campo.campos || []) {
          if (!sub.firma) continue;
          if (typeof sub.cuando === 'function' && !sub.cuando(d, item)) continue;
          if (!has(item[sub.k])) faltan.push(`${sub.label} de "${nombre}" (solapa ${solapa.titulo})`);
        }
      });
      return;
    }
    if (!campo.firma) return;
    if (!campoCompleto(campo, d)) faltan.push(`${campo.label} (solapa ${solapa.titulo})`);
  });
  if ((fotosCount || 0) === 0) faltan.push('Al menos una foto (solapa Fotos)');

  const errores = [];
  const avisos = [];
  for (const regla of REGLAS) {
    let activa = false;
    try { activa = !!regla.cuando(d); } catch (e) { activa = false; }
    if (!activa) continue;
    const texto = typeof regla.mensaje === 'function' ? regla.mensaje(d) : regla.mensaje;
    (regla.nivel === 'error' ? errores : avisos).push({ texto, destacar: !!regla.destacar });
  }
  return { faltan, errores, avisos: avisos.concat(avisosSemaforo(d)) };
}

function missingForSign(data, fotosCount) {
  const v = validar(data, fotosCount);
  return [...v.faltan, ...v.errores.map((e) => e.texto)];
}

// --- grado de avance por solapa -------------------------------------------
function completeness(data, fotosCount) {
  const d = normalizar({ ...data });
  const secs = {};
  let done = 0, total = 0;

  for (const solapa of solapasVisibles(d)) {
    if (solapa.especial || solapa.pendiente) continue;
    const req = [];
    for (const grupo of solapa.grupos || []) {
      if (!visible(grupo, d)) continue;
      for (const campo of grupo.campos || []) {
        if (!visible(campo, d) || !campo.firma) continue;
        req.push(campoCompleto(campo, d));
      }
    }
    if (!req.length) continue;
    const ok = req.filter(Boolean).length;
    secs[solapa.id] = { label: solapa.titulo, done: ok, total: req.length, state: ok === req.length ? 'ok' : ok > 0 ? 'part' : 'no' };
    done += ok; total += req.length;
  }
  const fOk = (fotosCount || 0) > 0;
  secs.fotos = { label: 'Fotos', done: fOk ? 1 : 0, total: 1, state: fOk ? 'ok' : 'no' };
  done += fOk ? 1 : 0; total += 1;

  return { secs, pct: total ? Math.round((done / total) * 100) : 0 };
}

// --- texto legible de cualquier valor (PDF, impresión, Excel) -------------
function textoDe(campo, d) {
  const v = valorDe(campo, d);
  if (!has(v)) return '';
  switch (campo.tipo) {
    case 'multi': {
      let t = v.join(', ');
      const det = d[campo.k + 'OtroDetalle'];
      if (campo.otro && has(det)) t += ` (otro: ${det})`;
      return t;
    }
    case 'lista': {
      const det = d[campo.k + 'OtroDetalle'];
      return campo.otro && has(det) ? `${v} (${det})` : String(v);
    }
    case 'tablaFija':
      return (campo.filas || []).filter((f) => has(v[f])).map((f) => `${etiquetaFila(campo, f)}: ${v[f]}`).join(' · ');
    case 'contorno': {
      const partes = [];
      if (v.archivo) partes.push(`archivo ${v.archivo.originalName || ''}`.trim());
      if ((v.puntos || []).length) partes.push(`${v.puntos.length} puntos marcados con GPS`);
      return partes.join(' · ');
    }
    case 'archivo': return v.originalName || 'archivo adjunto';
    case 'indicadores': {
      const cargados = v.filter((i) => has(i.actual) || has(i.proyectada));
      return cargados.length ? `${cargados.length} indicador${cargados.length > 1 ? 'es' : ''} cargado${cargados.length > 1 ? 's' : ''}` : '';
    }
    case 'repetidor': {
      const nombres = v.map((it, i) => it[campo.campoTitulo || 'nombre'] || `${campo.etiquetaItem || 'ítem'} ${i + 1}`);
      return `${v.length} ${campo.etiquetaItem || 'ítem'}${v.length > 1 ? 's' : ''}: ${nombres.join(', ')}`;
    }
    default: return String(v);
  }
}

module.exports = {
  has, etiquetaFila, visible, solapasVisibles, recorrerCampos,
  emptyData, normalizar, valorInicial, valorDe, calcular, congelar, valorCalculado, semaforoDe, marcaSemaforo, semaforos, fotosDeItems, campoCompleto,
  validar, missingForSign, completeness, textoDe
};
