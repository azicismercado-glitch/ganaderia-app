// Formulario para cargar sin conexión: un solo archivo HTML que el técnico se
// baja al celular y usa en el campo sin señal.
//
// Se arma EN EL MOMENTO a partir de la misma definición que usa la app
// (/form), así nunca queda desincronizado. Lo único propio de esta versión
// son los manejadores: en vez de mandar al servidor, guardan en el navegador
// y exportan un .json que después se importa en la app.
const fs = require('fs');
const path = require('path');
const { bundle } = require('./formBundle');

const CSS = () => fs.readFileSync(path.join(__dirname, '..', 'public', 'styles.css'), 'utf8');

const APP = String.raw`
const { DEF, MOTOR, RENDER } = window.FORM;
const { SOLAPAS } = DEF;
const { escH, esc, ac, renderCampo, agruparEnFilas } = RENDER;
RENDER.setEditable(true);

const CLAVE = 'ganaderia-offline-v1';
let state = { data: MOTOR.emptyData(), fotos: [], solapa: 'estab', sinExportar: false, falla: false };

// --- guardado en el teléfono ---
// En IndexedDB, que tiene lugar para las fotos (localStorage se llena con una
// o dos). Si el navegador no lo permite, se cae a localStorage.
let bd = null;
function abrirBD() {
  return new Promise((ok, mal) => {
    const p = indexedDB.open('ganaderia-offline', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('diagnostico');
    p.onsuccess = () => ok(p.result);
    p.onerror = () => mal(p.error);
  });
}
function enBD(modo, accion) {
  return new Promise((ok, mal) => {
    const t = bd.transaction('diagnostico', modo);
    const p = accion(t.objectStore('diagnostico'));
    t.oncomplete = () => ok(p.result);
    t.onerror = t.onabort = () => mal(t.error || new Error('no hay lugar'));
  });
}
async function cargar() {
  let g = null;
  try { bd = await abrirBD(); g = await enBD('readonly', (s) => s.get(CLAVE)); } catch (e) { bd = null; }
  try { if (!g) g = JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch (e) { /* guardado anterior roto */ }
  if (g && g.data) { state.data = MOTOR.normalizar(g.data); state.fotos = g.fotos || []; state.sinExportar = !!g.sinExportar; }
}
let timer = null;
async function guardarAhora() {
  clearTimeout(timer);
  timer = null;
  const g = { data: state.data, fotos: state.fotos, sinExportar: state.sinExportar };
  try {
    if (bd) { await enBD('readwrite', (s) => s.put(g, CLAVE)); try { localStorage.removeItem(CLAVE); } catch (e) { /* nada */ } }
    else localStorage.setItem(CLAVE, JSON.stringify(g));
    state.falla = false;
  } catch (e) { state.falla = true; }
  pintarEstado();
}
function guardar() {
  state.sinExportar = true;
  clearTimeout(timer);
  timer = setTimeout(guardarAhora, 400);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) guardarAhora(); });
const guardarYRedibujar = () => { guardar(); render(); };
// Actualiza totales y calculados sin rehacer el HTML.
const refrescar = () => { RENDER.refrescarDerivados(document, state.data); pintarEstado(); };

// --- campos de la raíz ---
function setCampo(k, v) { state.data[k] = v; guardar(); }
function setCampoYRedibujar(k, v) { state.data[k] = v; guardarYRedibujar(); }
function setChip(k, v) { state.data[k] = state.data[k] === v ? '' : v; guardarYRedibujar(); }
function alternar(k, v) {
  if (!Array.isArray(state.data[k])) state.data[k] = [];
  const a = state.data[k], i = a.indexOf(v);
  if (i >= 0) a.splice(i, 1); else a.push(v);
  guardarYRedibujar();
}

// --- tablas ---
function setTablaFija(k, fila, col, valor, unaCol) {
  if (!state.data[k] || typeof state.data[k] !== 'object') state.data[k] = {};
  if (unaCol) state.data[k][fila] = valor;
  else { if (!state.data[k][fila]) state.data[k][fila] = {}; state.data[k][fila][col] = valor; }
  guardar();
}
function agregarFila(k) { if (!Array.isArray(state.data[k])) state.data[k] = []; state.data[k].push({}); guardarYRedibujar(); }
function quitarFila(k, i) { state.data[k].splice(i, 1); guardarYRedibujar(); }
function setFila(k, i, col, v) { if (!state.data[k][i]) state.data[k][i] = {}; state.data[k][i][col] = v; guardar(); }
// La categoría del nomenclador manda sobre la subcategoría: al cambiarla hay
// que limpiar la que colgaba de ella y redibujar.
function setFilaYRedibujar(k, i, col, v) {
  if (!state.data[k][i]) state.data[k][i] = {};
  const fila = state.data[k][i];
  if (fila[col] !== v) {
    let campo = null;
    MOTOR.recorrerCampos(state.data, (c) => { if (c.k === k) campo = c; }, { soloVisibles: false });
    ((campo && campo.columnas) || []).forEach((c2) => { if (c2.depende === col) fila[c2.k] = ''; });
  }
  fila[col] = v;
  guardarYRedibujar();
}
function setIndicador(i, col, v) { if (state.data.indicadores[i]) { state.data.indicadores[i][col] = v; guardar(); } }

// --- repetidores ---
const item = (k, i) => { if (!Array.isArray(state.data[k])) state.data[k] = []; if (!state.data[k][i]) state.data[k][i] = {}; return state.data[k][i]; };
function agregarItem(k) { if (!Array.isArray(state.data[k])) state.data[k] = []; state.data[k].push({}); guardarYRedibujar(); }
function quitarItem(k, i) { state.data[k].splice(i, 1); guardarYRedibujar(); }
function setCampoRep(k, i, sk, v) { item(k, i)[sk] = v; guardar(); }
function setCampoYRedibujarRep(k, i, sk, v) { item(k, i)[sk] = v; guardarYRedibujar(); }
function setChipRep(k, i, sk, v) { const it = item(k, i); it[sk] = it[sk] === v ? '' : v; guardarYRedibujar(); }
function alternarRep(k, i, sk, v) {
  const it = item(k, i);
  if (!Array.isArray(it[sk])) it[sk] = [];
  const j = it[sk].indexOf(v);
  if (j >= 0) it[sk].splice(j, 1); else it[sk].push(v);
  guardarYRedibujar();
}

// --- archivos: sin conexión se guardan como dataUrl y viajan en el .json ---
const { campoDeRuta } = RENDER;
const MAXIMO_ADJUNTO = 10 * 1024 * 1024;
async function subirArchivo(ruta, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const { k, anidado } = campoDeRuta(ruta);
  try {
    const liviano = await RENDER.achicarImagen(f, RENDER.LADO_DOCUMENTO);
    if (liviano.size > MAXIMO_ADJUNTO) throw new Error('El archivo pesa más de 10 MB. Subilo después, desde la app.');
    const dataUrl = await RENDER.aDataUrl(liviano);
    const a = { dataUrl, originalName: f.name, mimetype: liviano.type || '', url: dataUrl };
    if (anidado) state.data[k] = Object.assign({ puntos: [] }, state.data[k] || {}, { [anidado]: a });
    else state.data[k] = a;
    guardarYRedibujar();
  } catch (e) { aviso(e.message, true); input.value = ''; }
}
function quitarArchivo(ruta) {
  const { k, anidado } = campoDeRuta(ruta);
  if (anidado) state.data[k] = Object.assign({}, state.data[k] || {}, { [anidado]: null });
  else state.data[k] = null;
  guardarYRedibujar();
}

// --- GPS ---
function gpsActual() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Este dispositivo no permite ubicación.'));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
      (e) => rej(new Error('No se pudo obtener la ubicación: ' + e.message)),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}
async function usarMiUbicacion(k) {
  try { const p = await gpsActual(); state.data[k] = p.lat + ', ' + p.lng; guardarYRedibujar(); }
  catch (e) { aviso(e.message, true); }
}
async function usarMiUbicacionRep(k, i, sk) {
  try { const p = await gpsActual(); item(k, i)[sk] = p.lat + ', ' + p.lng; guardarYRedibujar(); }
  catch (e) { aviso(e.message, true); }
}
async function marcarPunto(k) {
  try {
    const p = await gpsActual();
    const v = state.data[k] || { archivo: null, puntos: [] };
    v.puntos = (v.puntos || []).concat([p]);
    state.data[k] = v; guardarYRedibujar();
  } catch (e) { aviso(e.message, true); }
}
function deshacerPunto(k) { state.data[k].puntos.pop(); guardarYRedibujar(); }
function borrarContorno(k) { state.data[k].puntos = []; guardarYRedibujar(); }
function bajarKml(k) {
  const pts = (state.data[k] || {}).puntos || [];
  if (pts.length < 3) return;
  const coords = pts.concat([pts[0]]).map((p) => p.lng + ',' + p.lat + ',0').join(' ');
  bajar('contorno.kml',
    '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark>' +
    '<name>' + esc(state.data.establecimiento || 'Establecimiento') + '</name><Polygon><outerBoundaryIs><LinearRing>' +
    '<coordinates>' + coords + '</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>',
    'application/vnd.google-earth.kml+xml');
}

// --- fotos ---
async function subirFoto(slot, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  try {
    aviso('Guardando la foto…');
    // La ubicación puede tardar varios segundos: la foto se guarda primero.
    const liviana = await RENDER.achicarImagen(f, RENDER.LADO_FOTO);
    const foto = { slotIndex: slot, dataUrl: await RENDER.aDataUrl(liviana), mimetype: liviana.type, lat: null, lng: null };
    state.fotos = state.fotos.filter((x) => x.slotIndex !== slot).concat([foto]);
    guardarYRedibujar();
    const p = await gpsActual().catch(() => null);
    if (p) { foto.lat = p.lat; foto.lng = p.lng; guardar(); }
  } catch (e) { aviso(e.message, true); }
}
async function subirFotoSitio(k, i, sk, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const it = item(k, i);
  try {
    aviso('Guardando la foto…');
    const liviana = await RENDER.achicarImagen(f, RENDER.LADO_FOTO);
    const dataUrl = await RENDER.aDataUrl(liviana);
    const foto = { dataUrl, url: dataUrl, mimetype: liviana.type, lat: null, lng: null, fecha: new Date().toISOString() };
    it[sk] = foto;
    guardarYRedibujar();
    const p = await gpsActual().catch(() => null);
    if (p) { foto.lat = p.lat; foto.lng = p.lng; guardar(); }
  } catch (e) { aviso(e.message, true); }
}
function quitarFotoSitio(k, i, sk) { item(k, i)[sk] = null; guardarYRedibujar(); }
function borrarFoto(slot) { state.fotos = state.fotos.filter((x) => x.slotIndex !== slot); guardarYRedibujar(); }

// --- exportar / retomar ---
function bajar(nombre, contenido, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo || 'application/json' }));
  a.download = nombre; a.click();
  URL.revokeObjectURL(a.href);
}
function exportar() {
  const nombre = (state.data.establecimiento || 'diagnostico').replace(/[^\w\-]+/g, '-').toLowerCase();
  bajar('ganaderia-' + nombre + '-' + new Date().toISOString().slice(0, 10) + '.json',
    // "url" repite el contenido del adjunto: no se exporta dos veces.
    JSON.stringify({ data: state.data, fotos: state.fotos }, function (k, v) { return k === 'url' && this.dataUrl ? undefined : v; }));
  state.sinExportar = false;
  guardarAhora();
}
function abrirArchivo(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const j = JSON.parse(fr.result);
      if (!j.data) throw new Error('El archivo no tiene datos de diagnóstico.');
      state.data = MOTOR.normalizar(j.data);
      Object.values(state.data).forEach((v) => {
        [v, v && v.archivo].forEach((a) => { if (a && a.dataUrl) a.url = a.dataUrl; });
      });
      MOTOR.fotosDeItems(state.data).forEach((x) => { if (x.foto.dataUrl) x.foto.url = x.foto.dataUrl; });
      state.fotos = j.fotos || [];
      guardarYRedibujar();
      aviso('Diagnóstico abierto. Podés seguir cargándolo.');
    } catch (e) { aviso('No se pudo abrir: ' + e.message, true); }
  };
  fr.readAsText(f);
}
function empezarDeCero() {
  if (!confirm('Se borra lo cargado en este teléfono. ¿Seguro?')) return;
  state.data = MOTOR.emptyData(); state.fotos = []; state.sinExportar = false;
  guardarAhora();
  render();
}

// --- pantalla ---
function pintarEstado() {
  const el = document.getElementById('estado');
  if (!el) return;
  const v = MOTOR.validar(state.data, state.fotos.length);
  const pct = MOTOR.completeness(state.data, state.fotos.length).pct;
  el.innerHTML = (state.falla ? '<div style="color:#9B1C1C"><b>NO SE ESTÁ GUARDANDO en este teléfono (falta lugar). Exportá el archivo ahora.</b></div>' : '') +
    '<b>' + pct + '% completo</b> · ' +
    (v.faltan.length ? v.faltan.length + ' dato(s) obligatorio(s) sin cargar' : 'datos obligatorios completos') +
    (state.sinExportar ? ' · <span style="color:#9B1C1C">sin exportar</span>' : ' · exportado');
}

function render() {
  const vis = MOTOR.solapasVisibles(state.data).filter((s) => !s.especial || s.especial === 'fotos' || s.especial === 'seguimiento');
  if (!vis.some((s) => s.id === state.solapa)) state.solapa = vis[0].id;
  const tabs = vis.map((s) => '<button class="' + (state.solapa === s.id ? 'active' : '') + '"' +
    ac('irSolapa', { tab: s.id }) + '>' + esc(s.tituloCorto || s.titulo) + '</button>').join('');

  const solapa = SOLAPAS.find((s) => s.id === state.solapa);
  let cuerpo;
  if (solapa.especial === 'fotos') cuerpo = pantallaFotos();
  else if (solapa.pendiente) cuerpo = '<div class="section-card"><div class="empty-state">Esta solapa todavía no tiene campos cargados.</div></div>';
  else {
    cuerpo = (solapa.grupos || []).filter((g) => MOTOR.visible(g, state.data)).map((g) => {
      const campos = (g.campos || []).filter((c) => MOTOR.visible(c, state.data));
      if (!campos.length) return '';
      return '<div class="section-card"><div class="section-title"><i class="ti ' + esc(solapa.icono || 'ti-forms') + '"></i> ' +
        esc(g.titulo || solapa.titulo) + '</div>' + agruparEnFilas(campos, state.data) + '</div>';
    }).join('');
  }

  const i = vis.findIndex((s) => s.id === state.solapa);
  const nav = '<div class="nav-row">' +
    (i > 0 ? '<button class="nav-btn"' + ac('irSolapa', { tab: vis[i - 1].id }) + '>« ' + esc(vis[i - 1].tituloCorto || vis[i - 1].titulo) + '</button>' : '<span></span>') +
    (i < vis.length - 1 ? '<button class="nav-btn primary"' + ac('irSolapa', { tab: vis[i + 1].id }) + '>' + esc(vis[i + 1].tituloCorto || vis[i + 1].titulo) + ' »</button>' : '<span></span>') +
    '</div>';

  document.getElementById('tabs').innerHTML = tabs;
  document.getElementById('cuerpo').innerHTML = cuerpo + nav;
  pintarEstado();
}
function irSolapa(id) { state.solapa = id; render(); }

function pantallaFotos() {
  const slots = [0, 1, 2, 3, 4, 5].map((i) => {
    const f = state.fotos.find((x) => x.slotIndex === i);
    if (f) return '<div class="photo-slot filled"><img src="' + esc(f.dataUrl) + '" alt="Foto ' + (i + 1) + '">' +
      '<button class="photo-remove"' + ac('borrarFoto', { i }) + '>×</button></div>';
    return '<div class="photo-slot"><label style="display:block;text-align:center;cursor:pointer">' +
      '<div class="hint">Foto ' + (i + 1) + '</div>' +
      '<input type="file" accept="image/*" capture="environment" style="display:none"' + ac('subirFoto', { i }) + '>' +
      '<i class="ti ti-camera-plus"></i></label></div>';
  }).join('');
  return '<div class="section-card"><div class="section-title"><i class="ti ti-camera"></i> Fotos del establecimiento</div>' +
    '<div class="hint" style="margin-bottom:8px">Hasta 6 fotos, con las coordenadas del lugar.</div>' +
    '<div class="photo-grid">' + slots + '</div></div>';
}

let avisoTimer = null;
function aviso(msg, esError) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (esError ? ' error' : '');
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { t.className = ''; }, esError ? 4500 : 2000);
}

window.addEventListener('beforeunload', (e) => { if (state.sinExportar) { e.preventDefault(); e.returnValue = ''; } });

// --- acciones: un solo escuchador por tipo de evento (sin onclick en el HTML) ---
const num = (x) => Number(x);
RENDER.despachador(document, {
  click: {
    exportar, empezarDeCero,
    irSolapa: (p) => irSolapa(p.tab),
    setChip: (p) => setChip(p.k, p.v),
    alternar: (p) => alternar(p.k, p.v),
    setChipRep: (p) => setChipRep(p.k, num(p.i), p.sk, p.v),
    alternarRep: (p) => alternarRep(p.k, num(p.i), p.sk, p.v),
    agregarFila: (p) => agregarFila(p.k),
    quitarFila: (p) => quitarFila(p.k, num(p.i)),
    agregarItem: (p) => agregarItem(p.k),
    quitarItem: (p) => quitarItem(p.k, num(p.i)),
    quitarArchivo: (p) => quitarArchivo(p.ruta),
    usarMiUbicacion: (p) => usarMiUbicacion(p.k),
    usarMiUbicacionRep: (p) => usarMiUbicacionRep(p.k, num(p.i), p.sk),
    marcarPunto: (p) => marcarPunto(p.k),
    deshacerPunto: (p) => deshacerPunto(p.k),
    borrarContorno: (p) => borrarContorno(p.k),
    bajarKml: (p) => bajarKml(p.k),
    quitarFotoSitio: (p) => quitarFotoSitio(p.k, num(p.i), p.sk),
    borrarFoto: (p) => borrarFoto(num(p.i))
  },
  // Mientras se tipea se guarda y se refrescan totales y calculados en el
  // lugar, sin rehacer el HTML.
  input: {
    setCampo: (p, el) => { setCampo(p.k, el.value); refrescar(); },
    setCampoRep: (p, el) => { setCampoRep(p.k, num(p.i), p.sk, el.value); refrescar(); },
    setTablaFija: (p, el) => { setTablaFija(p.k, p.f, p.c, el.value, p.una === '1'); refrescar(); },
    setFila: (p, el) => { setFila(p.k, num(p.i), p.c, el.value); refrescar(); },
    setIndicador: (p, el) => setIndicador(num(p.i), p.c, el.value)
  },
  // Al salir de un campo de texto solo se actualizan totales y calculados, en
  // el lugar: redibujar toda la pantalla ahí se come el clic siguiente o pisa
  // lo que se está tipeando. Los selects sí redibujan, porque cambian qué
  // campos se muestran.
  change: {
    setCampoYRedibujar: (p, el) => setCampoYRedibujar(p.k, el.value),
    setCampoYRedibujarRep: (p, el) => setCampoYRedibujarRep(p.k, num(p.i), p.sk, el.value),
    setCampo: (p, el) => { setCampo(p.k, el.value); refrescar(); },
    setCampoRep: (p, el) => { setCampoRep(p.k, num(p.i), p.sk, el.value); refrescar(); },
    setTablaFija: (p, el) => { setTablaFija(p.k, p.f, p.c, el.value, p.una === '1'); refrescar(); },
    setFila: (p, el) => { setFila(p.k, num(p.i), p.c, el.value); refrescar(); },
    setFilaYRedibujar: (p, el) => setFilaYRedibujar(p.k, num(p.i), p.c, el.value),
    setIndicador: (p, el) => setIndicador(num(p.i), p.c, el.value),
    subirArchivo: (p, el) => subirArchivo(p.ruta, el),
    subirFoto: (p, el) => subirFoto(num(p.i), el),
    subirFotoSitio: (p, el) => subirFotoSitio(p.k, num(p.i), p.sk, el),
    abrirArchivo: (p, el) => abrirArchivo(el)
  }
});

cargar().then(render);
`;

function htmlOffline() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Carga sin conexión — Diagnóstico de Ganadería Sostenible</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/tabler-icons/2.44.0/iconfont/tabler-icons.min.css">
<style>
${CSS()}
.offline-head{background:#1C2443;color:#fff;padding:12px 16px}
.offline-head h1{font-size:15px;margin:0}
.offline-head p{font-size:11.5px;opacity:.8;margin:2px 0 0}
.offline-acciones{display:flex;gap:8px;flex-wrap:wrap;padding:10px 16px;background:#fff;border-bottom:1px solid var(--border)}
#estado{padding:6px 16px;font-size:12px;background:#F6F7FB;border-bottom:1px solid var(--border)}
</style>
</head>
<body>
<div class="app" style="display:flex">
  <div class="offline-head">
    <h1>Diagnóstico de Ganadería Sostenible — carga sin conexión</h1>
    <p>Se guarda solo en este teléfono. Al volver a tener señal, exportá el archivo e importalo en la app.</p>
  </div>
  <div class="offline-acciones">
    <button class="add-row-btn" style="margin:0" data-ac="exportar"><i class="ti ti-download"></i> Exportar archivo</button>
    <label class="add-row-btn" style="margin:0;cursor:pointer"><i class="ti ti-folder-open"></i> Abrir archivo
      <input type="file" accept=".json" style="display:none" data-ac="abrirArchivo"></label>
    <button class="add-row-btn" style="margin:0" data-ac="empezarDeCero"><i class="ti ti-trash"></i> Empezar de cero</button>
  </div>
  <div id="estado"></div>
  <div class="tabs" id="tabs"></div>
  <div class="content" id="cuerpo"></div>
</div>
<div id="toast"></div>
<script>
${bundle()}
</script>
<script>
${APP}
</script>
</body>
</html>`;
}

module.exports = { htmlOffline };
