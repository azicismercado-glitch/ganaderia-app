// ============================================================================
// Pantalla del diagnóstico. No tiene los campos escritos a mano: los dibuja
// recorriendo la definición que sirve el servidor en /form-bundle.js.
// Agregar un campo al formulario es tocar SOLO /form/definicion.js.
// ============================================================================
'use strict';

const { DEF, MOTOR, PARAM, RENDER } = window.FORM;
const { SOLAPAS } = DEF;

// El dibujo de los campos es compartido con el formulario offline
// (/form/render.js): acá sólo se decide si se puede editar y qué hacen los
// manejadores. Escapar SIEMPRE lo que se interpola en HTML.
const { escH, esc, renderCampo, agruparEnFilas, panelAvisos, areaHa } = RENDER;

const STAGES = ['borrador', 'firmado_tecnico', 'firmado_provincia', 'firmado_cfi'];
const STAGE_LABELS = { borrador: 'Borrador', firmado_tecnico: 'Firmado por técnico', firmado_provincia: 'Firmado por provincia', firmado_cfi: 'Validado por CFI' };
const STAGE_ROLE = ['tecnico', 'provincia', 'cfi'];
const SIG_LABELS = { tecnico: 'Técnico de campo', provincia: 'Responsable provincial', cfi: 'Técnico CFI' };

let state = {
  token: localStorage.getItem('token') || null,
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  view: 'home', diags: [], currentId: null, currentDiag: null,
  activeTab: 'estab', loading: false, loginError: '', cambioClaveError: '',
  reauth: null, toastTimer: null
};

// ---------------------------------------------------------------- API ------
async function api(path, opts) {
  opts = opts || {};
  const headers = Object.assign({}, opts.headers || {});
  if (!(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch('/api' + path, Object.assign({}, opts, { headers }));
  const txt = await res.text();
  let body = null;
  try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = { error: txt }; }
  if (!res.ok) {
    const err = new Error((body && body.error) || 'Error ' + res.status);
    err.status = res.status; err.faltan = body && body.faltan;
    throw err;
  }
  return body;
}
function manejarErrorSesion(e) {
  if (e.status === 401) { cerrarSesion(); return true; }
  showToast(e.message, true);
  return false;
}

// ------------------------------------------------------------- sesión ------
function guardarSesion(token, user) {
  state.token = token; state.user = user;
  localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user));
}
function cerrarSesion() {
  state.token = null; state.user = null; state.view = 'home'; state.currentDiag = null; state.currentId = null;
  localStorage.removeItem('token'); localStorage.removeItem('user');
  render();
}

// -------------------------------------------------------------- render -----
async function render() {
  const login = document.getElementById('loginScreen');
  const app = document.getElementById('mainApp');
  if (!state.user) {
    app.style.display = 'none'; login.style.display = 'block';
    login.innerHTML = pantallaLogin();
    return;
  }
  if (state.user.debeCambiarClave) {
    app.style.display = 'none'; login.style.display = 'block';
    login.innerHTML = pantallaCambioClave();
    return;
  }
  login.style.display = 'none'; app.style.display = 'flex';
  document.getElementById('userBadge').innerHTML = badgeUsuario();

  const root = document.getElementById('viewRoot');
  if (state.view === 'home') {
    try { state.diags = await api('/diagnosticos'); } catch (e) { if (manejarErrorSesion(e)) return; }
    root.innerHTML = pantallaHome();
  } else {
    root.innerHTML = pantallaDetalle();
    prepararCanvas();
  }
  document.getElementById('reauthOverlay').innerHTML = state.reauth ? overlayReauth() : '';
}

// ------------------------------------------------------------- login -------
function pantallaLogin() {
  return `<div class="login-screen"><div class="login-card">
    <h1>Diagnóstico de Ganadería Sostenible</h1>
    <p class="prog">Bovinos de carne — CFI</p>
    ${state.loginError ? `<div class="login-error">${esc(state.loginError)}</div>` : ''}
    <div class="field-group"><label>Usuario</label><input type="text" id="loginUser" autocomplete="username"></div>
    <div class="field-group"><label>Contraseña</label><input type="password" id="loginPass" autocomplete="current-password"
      onkeydown="if(event.key==='Enter')entrar()"></div>
    <button class="btn-login" onclick="entrar()">Ingresar</button>
  </div></div>`;
}
async function entrar() {
  const username = document.getElementById('loginUser').value.trim();
  const password = document.getElementById('loginPass').value;
  state.loginError = '';
  try {
    const r = await api('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    guardarSesion(r.token, r.user);
  } catch (e) { state.loginError = e.message; }
  render();
}

function pantallaCambioClave() {
  return `<div class="login-screen"><div class="login-card">
    <h1>Cambiá tu contraseña</h1>
    <p class="prog">Es obligatorio en el primer ingreso.</p>
    ${state.cambioClaveError ? `<div class="login-error">${esc(state.cambioClaveError)}</div>` : ''}
    <div class="field-group"><label>Contraseña actual</label><input type="password" id="claveActual" autocomplete="current-password"></div>
    <div class="field-group"><label>Contraseña nueva</label><input type="password" id="claveNueva" autocomplete="new-password">
      <div class="hint">Al menos 10 caracteres, combinando letras y números.</div></div>
    <div class="field-group"><label>Repetí la contraseña nueva</label><input type="password" id="claveNueva2" autocomplete="new-password"
      onkeydown="if(event.key==='Enter')cambiarClave()"></div>
    <button class="btn-login" onclick="cambiarClave()">Guardar y entrar</button>
    <button class="btn-ghost" style="margin-top:8px" onclick="cerrarSesion()">Salir</button>
  </div></div>`;
}
async function cambiarClave() {
  const claveActual = document.getElementById('claveActual').value;
  const claveNueva = document.getElementById('claveNueva').value;
  const rep = document.getElementById('claveNueva2').value;
  state.cambioClaveError = '';
  if (claveNueva !== rep) { state.cambioClaveError = 'Las dos contraseñas nuevas no coinciden.'; return render(); }
  try {
    const r = await api('/auth/cambiar-clave', { method: 'POST', body: JSON.stringify({ claveActual, claveNueva }) });
    guardarSesion(r.token, r.user);
  } catch (e) { state.cambioClaveError = e.message; }
  render();
}

const badgeUsuario = () => `<div class="user-badge">
  <span><b>${esc(state.user.nombre)}</b> · ${esc(state.user.rolLabel)}</span>
  <button class="btn-ghost" onclick="cerrarSesion()"><i class="ti ti-logout"></i> Salir</button>
</div>`;

// --------------------------------------------------------------- home ------
function pantallaHome() {
  const esTecnico = state.user.role === 'tecnico';
  const filas = state.diags.map((d) => `
    <div class="diag-card" onclick="abrirDiag(${d.id})">
      <div>
        <b>${esc(d.establecimiento || 'Sin nombre')}</b>
        <div class="hint">${esc(d.productor || 's/d')}${d.deptoLocalidad ? ' · ' + esc(d.deptoLocalidad) : ''}${d.provincia ? ', ' + esc(d.provincia) : ''}</div>
      </div>
      <div style="text-align:right">
        <span class="badge-pill">${esc(d.stageLabel)}</span>
        <div class="hint">${d.completenessPct}% completo</div>
      </div>
    </div>`).join('');
  return `<div class="content">
    <div class="home-head">
      <h2>Diagnósticos</h2>
      ${esTecnico ? `<button class="btn-new" onclick="crearDiag()"><i class="ti ti-plus"></i> Nuevo diagnóstico</button>` : ''}
    </div>
    <div class="diag-list">${filas || '<div class="empty-state">Todavía no hay diagnósticos cargados.</div>'}</div>
  </div>`;
}
async function crearDiag() {
  try {
    const d = await api('/diagnosticos', { method: 'POST' });
    state.currentDiag = d; state.currentId = d.id; state.view = 'detail'; state.activeTab = 'estab';
    render();
  } catch (e) { manejarErrorSesion(e); }
}
async function abrirDiag(id) {
  try {
    const d = await api('/diagnosticos/' + id);
    state.currentDiag = d; state.currentId = id; state.view = 'detail'; state.activeTab = 'estab';
    render();
  } catch (e) { manejarErrorSesion(e); }
}
function irAHome() { state.view = 'home'; state.currentId = null; state.currentDiag = null; render(); }

// ------------------------------------------------------------- detalle -----
const dg = () => state.currentDiag;
const dat = () => state.currentDiag.data;
function puedeEditar() {
  const d = dg();
  const ok = !!d && state.user.role === 'tecnico' && d.docStatus === 'borrador';
  RENDER.setEditable(ok);
  return ok;
}
const solapasVisibles = () => MOTOR.solapasVisibles(dat());

function pantallaDetalle() {
  const d = dg();
  // Avisarle al renderizador si se puede editar ANTES de dibujar nada: el
  // contenido de la solapa se arma antes que el cartel de bloqueo, así que
  // si no se fija acá queda el valor de la pantalla anterior y los campos
  // de un diagnóstico ya firmado aparecen habilitados.
  puedeEditar();
  const vis = solapasVisibles();
  if (!vis.some((s) => s.id === state.activeTab)) state.activeTab = vis[0].id;
  const botones = vis.map((s) => {
    const c = d.completeness.secs[s.id];
    const punto = c ? `<span class="meter ${c.state}"></span>` : '';
    return `<button class="${state.activeTab === s.id ? 'active' : ''}" onclick="irSolapa('${s.id}')">${punto}${esc(s.tituloCorto || s.titulo)}</button>`;
  }).join('');

  return `<div class="detail-bar">
      <button class="btn-ghost" onclick="irAHome()"><i class="ti ti-arrow-left"></i> Volver</button>
      <div><b>${esc(d.data.establecimiento || 'Sin nombre')}</b> <span class="badge-pill">${esc(d.stageLabel)}</span></div>
      <div style="display:flex;gap:6px">
        <button class="btn-ghost" onclick="bajarPDF(${d.id})"><i class="ti ti-file-type-pdf"></i> PDF</button>
      </div>
    </div>
    ${barraAvance(d)}
    <div class="tabs">${botones}</div>
    <div class="content">${contenidoSolapa(d)}</div>`;
}
function irSolapa(id) { state.activeTab = id; render(); }

function barraAvance(d) {
  return `<div class="status-strip">
    <div class="bar-row"><div class="bar-track"><div class="bar-fill" style="width:${d.completeness.pct}%"></div></div>
    <span>${d.completeness.pct}% completo</span></div>
  </div>`;
}

function filaNav() {
  const ids = solapasVisibles().map((s) => s.id);
  const i = ids.indexOf(state.activeTab);
  const vis = solapasVisibles();
  const prev = i > 0 ? `<button class="nav-btn" onclick="irSolapa('${ids[i - 1]}')"><i class="ti ti-chevron-left"></i> ${esc(vis[i - 1].tituloCorto || vis[i - 1].titulo)}</button>` : '<span></span>';
  const next = i < ids.length - 1 ? `<button class="nav-btn primary" onclick="irSolapa('${ids[i + 1]}')">${esc(vis[i + 1].tituloCorto || vis[i + 1].titulo)} <i class="ti ti-chevron-right"></i></button>` : '<span></span>';
  return `<div class="nav-row">${prev}${next}</div>`;
}

function bannerBloqueo() {
  const d = dg();
  let html = '';
  if (d.rejection) {
    html += `<div class="rejection-banner"><strong><i class="ti ti-arrow-back-up"></i> Devuelto por ${esc(d.rejection.label)}</strong>Motivo: ${esc(d.rejection.motivo)}</div>`;
  }
  if (!puedeEditar()) html += `<div class="locked-banner"><i class="ti ti-lock"></i> Campos bloqueados — ya firmados o no corresponde a tu rol.</div>`;
  return html;
}

// --------------------------------------------- contenido de cada solapa ----
function contenidoSolapa(d) {
  const solapa = SOLAPAS.find((s) => s.id === state.activeTab);
  if (!solapa) return '';
  if (solapa.especial === 'fotos') return bannerBloqueo() + solapaFotos(d) + filaNav();
  if (solapa.especial === 'resumen') return solapaResumen(d);
  if (solapa.especial === 'firmas') return solapaFirmas(d);
  if (solapa.especial === 'historial') return solapaHistorial(d);
  if (solapa.pendiente) {
    return `<div class="section-card"><div class="section-title"><i class="ti ti-tools"></i> ${esc(solapa.titulo)}</div>
      <div class="empty-state">Esta solapa está definida pero todavía no tiene los campos cargados. Entra en la próxima tanda.</div>
    </div>${filaNav()}`;
  }

  const data = d.data;
  const grupos = (solapa.grupos || []).filter((g) => MOTOR.visible(g, data)).map((g) => {
    const campos = (g.campos || []).filter((c) => MOTOR.visible(c, data));
    if (!campos.length) return '';
    return `<div class="section-card">
      <div class="section-title"><i class="ti ${esc(solapa.icono || 'ti-forms')}"></i> ${esc(g.titulo || solapa.titulo)}</div>
      ${agruparEnFilas(campos, data)}
    </div>`;
  }).join('');

  return bannerBloqueo() + panelAvisos(d) + grupos + filaNav();
}

// Campos marcados con fila:2 se muestran de a dos por renglón.




// ------------------------------------------------------------ setters ------
let guardarTimer = null;
function programarGuardado() {
  clearTimeout(guardarTimer);
  guardarTimer = setTimeout(guardarYa, 500);
}
async function guardarYa() {
  clearTimeout(guardarTimer);
  if (!puedeEditar()) return;
  try {
    const r = await api('/diagnosticos/' + state.currentId + '/data', { method: 'PUT', body: JSON.stringify({ data: dat() }) });
    state.currentDiag = r;
    showToast('Borrador guardado');
  } catch (e) { manejarErrorSesion(e); }
}
function setCampo(k, v) { if (!puedeEditar()) return; dat()[k] = v; programarGuardado(); }
function setCampoYRedibujar(k, v) { if (!puedeEditar()) return; dat()[k] = v; guardarYa().then(render); }
function setChip(k, v) {
  if (!puedeEditar()) return;
  // Tocar el chip ya elegido lo desmarca.
  dat()[k] = dat()[k] === v ? '' : v;
  guardarYa().then(render);
}
function alternar(k, v) {
  if (!puedeEditar()) return;
  // Un diagnóstico viejo puede no tener la clave: sin este resguardo, el
  // click se cortaba en silencio.
  if (!Array.isArray(dat()[k])) dat()[k] = [];
  const a = dat()[k];
  const i = a.indexOf(v);
  if (i >= 0) a.splice(i, 1); else a.push(v);
  guardarYa().then(render);
}
function setTablaFija(k, fila, col, valor, unaCol) {
  if (!puedeEditar()) return;
  if (!dat()[k] || typeof dat()[k] !== 'object') dat()[k] = {};
  if (unaCol) dat()[k][fila] = valor;
  else { if (!dat()[k][fila]) dat()[k][fila] = {}; dat()[k][fila][col] = valor; }
  programarGuardado();
}
function agregarFila(k) {
  if (!puedeEditar()) return;
  if (!Array.isArray(dat()[k])) dat()[k] = [];
  dat()[k].push({});
  guardarYa().then(render);
}
function quitarFila(k, i) {
  if (!puedeEditar()) return;
  dat()[k].splice(i, 1);
  guardarYa().then(render);
}
function setFila(k, i, col, valor) {
  if (!puedeEditar()) return;
  if (!dat()[k][i]) dat()[k][i] = {};
  dat()[k][i][col] = valor;
  programarGuardado();
}

// ------------------------------------------------------------ archivos -----
async function subirArchivo(ruta, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const fd = new FormData();
  fd.append('archivo', f);
  try {
    await api(`/diagnosticos/${state.currentId}/${ruta}`, { method: 'POST', body: fd });
    showToast('Archivo cargado');
    await recargarDiag();
  } catch (e) { manejarErrorSesion(e); input.value = ''; }
}
async function quitarArchivo(ruta) {
  try {
    await api(`/diagnosticos/${state.currentId}/${ruta}`, { method: 'DELETE' });
    await recargarDiag();
  } catch (e) { manejarErrorSesion(e); }
}
async function recargarDiag() {
  try { state.currentDiag = await api('/diagnosticos/' + state.currentId); render(); }
  catch (e) { manejarErrorSesion(e); }
}

// ------------------------------------------------------------ GPS ----------
function gpsActual() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Este dispositivo no permite ubicación.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
      (e) => reject(new Error('No se pudo obtener la ubicación: ' + e.message)),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}
async function usarMiUbicacion(k) {
  try { const p = await gpsActual(); setCampo(k, `${p.lat}, ${p.lng}`); await guardarYa(); render(); }
  catch (e) { showToast(e.message, true); }
}
async function marcarPunto(k) {
  try {
    const p = await gpsActual();
    const v = dat()[k] || { archivo: null, puntos: [] };
    v.puntos = (v.puntos || []).concat([p]);
    dat()[k] = v;
    await guardarYa(); render();
  } catch (e) { showToast(e.message, true); }
}
function deshacerPunto(k) { const v = dat()[k]; v.puntos.pop(); guardarYa().then(render); }
function borrarContorno(k) { const v = dat()[k]; v.puntos = []; guardarYa().then(render); }

// Superficie aproximada del polígono (fórmula del área esférica simplificada).

function bajarKml(k) {
  const pts = (dat()[k] || {}).puntos || [];
  const coords = pts.concat([pts[0]]).map((p) => `${p.lng},${p.lat},0`).join(' ');
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>${esc(dat().establecimiento || 'Establecimiento')}</name>
<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon>
</Placemark></Document></kml>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }));
  a.download = 'contorno.kml';
  a.click();
  URL.revokeObjectURL(a.href);
}

// --------------------------------------------------------------- fotos -----
function solapaFotos(d) {
  const slots = [0, 1, 2, 3, 4, 5].map((i) => {
    const f = d.fotos.find((x) => x.slot_index === i);
    if (f) {
      return `<div class="photo-slot">
        <img src="${esc(f.url)}" alt="Foto ${i + 1}">
        <div class="hint">${f.lat != null ? `${f.lat}, ${f.lng}` : 'Sin coordenadas'}</div>
        ${puedeEditar() ? `<button class="add-row-btn" style="margin:4px 0 0" onclick="borrarFoto(${i})">Quitar</button>` : ''}
      </div>`;
    }
    return `<div class="photo-slot empty">
      <div class="hint">Foto ${i + 1}</div>
      <input type="file" accept="image/*" capture="environment" ${puedeEditar() ? '' : 'disabled'} onchange="subirFoto(${i},this)">
    </div>`;
  }).join('');
  return `<div class="section-card"><div class="section-title"><i class="ti ti-camera"></i> Fotos del establecimiento</div>
    <div class="hint" style="margin-bottom:8px">Hasta 6 fotos. Se guardan con las coordenadas del lugar donde se sacaron.</div>
    <div class="photo-grid">${slots}</div></div>`;
}
async function subirFoto(slot, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const fd = new FormData();
  fd.append('foto', f);
  try {
    const p = await gpsActual().catch(() => null);
    if (p) { fd.append('lat', p.lat); fd.append('lng', p.lng); }
    await api(`/diagnosticos/${state.currentId}/fotos/${slot}`, { method: 'POST', body: fd });
    await recargarDiag();
  } catch (e) { manejarErrorSesion(e); }
}
async function borrarFoto(slot) {
  try { await api(`/diagnosticos/${state.currentId}/fotos/${slot}`, { method: 'DELETE' }); await recargarDiag(); }
  catch (e) { manejarErrorSesion(e); }
}

// ------------------------------------------------------------- resumen -----
function solapaResumen(d) {
  const data = d.data;
  const bloques = MOTOR.solapasVisibles(data).filter((s) => !s.especial && !s.pendiente).map((s) => {
    const filas = [];
    (s.grupos || []).filter((g) => MOTOR.visible(g, data)).forEach((g) => {
      (g.campos || []).filter((c) => MOTOR.visible(c, data) && c.tipo !== 'nota').forEach((c) => {
        const t = MOTOR.textoDe(c, data);
        if (MOTOR.has(t)) filas.push(`<div class="resumen-kv"><span>${esc(c.label)}</span><b>${esc(t)}${c.unidad && (c.tipo === 'numero' || c.tipo === 'calculado') ? ' ' + esc(c.unidad) : ''}</b></div>`);
      });
    });
    if (!filas.length) return '';
    return `<div class="section-card"><div class="section-title"><i class="ti ${esc(s.icono)}"></i> ${esc(s.titulo)}</div>${filas.join('')}</div>`;
  }).join('');
  return panelAvisos(d) + (bloques || '<div class="empty-state">Todavía no hay datos cargados.</div>') + filaNav();
}

// -------------------------------------------------------------- firmas -----
function solapaFirmas(d) {
  const idx = STAGES.indexOf(d.docStatus);
  const faltan = [...(d.validacion.faltan || []), ...(d.validacion.errores || []).map((e) => e.texto)];
  const aviso = faltan.length
    ? `<div class="missing-banner"><strong><i class="ti ti-alert-triangle"></i> Falta completar antes de firmar</strong>${faltan.map((f) => `<div>• ${esc(f)}</div>`).join('')}</div>`
    : '';
  const pasos = STAGE_ROLE.map((rol, i) => tarjetaFirma(d, rol, i, idx)).join('');
  return `${aviso}${informeCFI(d)}<div class="sig-grid">${pasos}</div>${filaNav()}`;
}

function tarjetaFirma(d, rol, orden, idxActual) {
  const s = d.signatures[rol];
  const meTocaAhora = idxActual === orden && state.user.role === rol && !s;
  const faltan = [...(d.validacion.faltan || []), ...(d.validacion.errores || []).map((e) => e.texto)];
  const bloqueado = rol === 'tecnico' && faltan.length > 0;

  let cuerpo;
  if (s) {
    cuerpo = `<div class="signed-meta">
      <div><b>Firmado</b> por ${esc(s.usuario)}</div>
      <div>${new Date(s.timestamp).toLocaleString('es-AR')}</div>
      ${s.geo ? `<div class="hint">Ubicación: ${esc(s.geo)}</div>` : ''}
      ${s.conObservaciones && s.observaciones ? `<div class="hint">Observaciones: ${esc(s.observaciones)}</div>` : ''}
      <div class="hint" style="word-break:break-all">Huella SHA-256: ${esc(s.hash)}</div>
      ${s.image ? `<img class="sig-preview" src="${esc(s.image)}" alt="Firma">` : ''}
    </div>`;
  } else if (meTocaAhora) {
    cuerpo = `<div>
      <div class="hint">Dibujá tu firma con el dedo o el mouse:</div>
      <canvas id="canvas-${rol}" width="300" height="110" style="border:1px dashed var(--border);border-radius:8px;touch-action:none;width:100%"></canvas>
      <button class="add-row-btn" type="button" onclick="limpiarCanvas('${rol}')">Borrar firma</button>
      ${rol !== 'tecnico' ? `<textarea class="obs-textarea" id="obs-${rol}" placeholder="Observaciones (obligatorias para devolver)"></textarea>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <button class="btn-primary" ${bloqueado ? 'disabled' : ''} onclick="pedirFirma('${rol}','validar')"><i class="ti ti-signature"></i> Firmar</button>
        ${rol !== 'tecnico' ? `<button class="btn-reject" onclick="pedirFirma('${rol}','rechazar')"><i class="ti ti-arrow-back-up"></i> Devolver</button>` : ''}
      </div>
      ${bloqueado ? '<div class="hint">Completá lo que falta arriba para poder firmar.</div>' : ''}
    </div>`;
  } else {
    cuerpo = `<div class="hint">${idxActual > orden ? 'Pendiente' : idxActual === orden ? 'Le toca firmar a este rol.' : 'Todavía no es su turno.'}</div>`;
  }
  return `<div class="sig-card"><div class="section-title"><i class="ti ti-user-check"></i> ${SIG_LABELS[rol]}</div>${cuerpo}</div>`;
}

function informeCFI(d) {
  if (state.user.role !== 'cfi' || d.docStatus !== 'firmado_provincia') {
    return d.informeConformidad ? `<div class="section-card"><div class="section-title"><i class="ti ti-file-certificate"></i> Conformidad Técnica</div>
      <div class="final-doc">${esc(d.informeConformidad)}</div></div>` : '';
  }
  return `<div class="section-card"><div class="section-title"><i class="ti ti-file-certificate"></i> Conformidad Técnica</div>
    <button class="generar-btn" onclick="generarInforme()"><i class="ti ti-wand"></i> Generar borrador automático</button>
    <textarea class="informe-textarea" id="informeTexto" oninput="guardarInforme(this.value)">${esc(d.informeConformidad)}</textarea>
  </div>`;
}
async function generarInforme() {
  try { const r = await api(`/diagnosticos/${state.currentId}/informe/generar`, { method: 'POST' }); state.currentDiag.informeConformidad = r.informeConformidad; render(); }
  catch (e) { manejarErrorSesion(e); }
}
let informeTimer = null;
function guardarInforme(texto) {
  state.currentDiag.informeConformidad = texto;
  clearTimeout(informeTimer);
  informeTimer = setTimeout(() => {
    api(`/diagnosticos/${state.currentId}/informe`, { method: 'PUT', body: JSON.stringify({ texto }) }).catch(manejarErrorSesion);
  }, 600);
}

// --- canvas de firma ---
function prepararCanvas() {
  STAGE_ROLE.forEach((rol) => {
    const c = document.getElementById('canvas-' + rol);
    if (!c || c.dataset.listo) return;
    c.dataset.listo = '1';
    const ctx = c.getContext('2d');
    ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
    let dibujando = false;
    const pos = (e) => {
      const r = c.getBoundingClientRect();
      const t = e.touches ? e.touches[0] : e;
      return { x: (t.clientX - r.left) * (c.width / r.width), y: (t.clientY - r.top) * (c.height / r.height) };
    };
    const empezar = (e) => { e.preventDefault(); dibujando = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    const mover = (e) => { if (!dibujando) return; e.preventDefault(); const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); };
    const terminar = () => { dibujando = false; };
    c.addEventListener('mousedown', empezar); c.addEventListener('mousemove', mover);
    c.addEventListener('mouseup', terminar); c.addEventListener('mouseleave', terminar);
    c.addEventListener('touchstart', empezar); c.addEventListener('touchmove', mover); c.addEventListener('touchend', terminar);
  });
}
function limpiarCanvas(rol) {
  const c = document.getElementById('canvas-' + rol);
  if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
}
function canvasTieneDibujo(rol) {
  const c = document.getElementById('canvas-' + rol);
  if (!c) return false;
  const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 0) return true;
  return false;
}

// --- reautenticación antes de firmar ---
function pedirFirma(rol, accion) {
  const obsEl = document.getElementById('obs-' + rol);
  const obs = obsEl ? obsEl.value.trim() : '';
  if (accion === 'rechazar' && !obs) { showToast('Para devolver, contá el motivo en observaciones.', true); return; }
  if (accion === 'validar' && !canvasTieneDibujo(rol)) { showToast('Dibujá tu firma antes de continuar.', true); return; }
  const c = document.getElementById('canvas-' + rol);
  state.reauth = { rol, accion, observaciones: obs, imagen: accion === 'validar' && c ? c.toDataURL('image/png') : null, error: '' };
  render();
}
function cancelarReauth() { state.reauth = null; render(); }
function overlayReauth() {
  const r = state.reauth;
  return `<div class="reauth-overlay"><div class="reauth-modal">
    <h3>${r.accion === 'validar' ? 'Confirmá tu identidad para firmar' : 'Confirmá tu identidad para devolver'}</h3>
    <p class="hint">Volvé a escribir tu contraseña. Queda registrado en el historial del diagnóstico.</p>
    ${r.error ? `<div class="login-error">${esc(r.error)}</div>` : ''}
    <input type="password" id="reauthPass" autocomplete="current-password" onkeydown="if(event.key==='Enter')confirmarFirma()">
    <div class="reauth-actions">
      <button class="btn-ghost" onclick="cancelarReauth()">Cancelar</button>
      <button class="btn-primary" onclick="confirmarFirma()">Confirmar</button>
    </div>
  </div></div>`;
}
async function confirmarFirma() {
  const r = state.reauth;
  const password = document.getElementById('reauthPass').value;
  let geo = 'Sin geolocalización';
  try { const p = await gpsActual(); geo = `${p.lat}, ${p.lng}`; } catch (e) { /* firmar sin GPS es válido */ }
  try {
    const d = await api(`/diagnosticos/${state.currentId}/firmar`, {
      method: 'POST',
      body: JSON.stringify({ action: r.accion, password, observaciones: r.observaciones, signatureImage: r.imagen, geo })
    });
    state.currentDiag = d; state.reauth = null;
    showToast(r.accion === 'validar' ? 'Diagnóstico firmado' : 'Diagnóstico devuelto');
  } catch (e) {
    if (e.status === 401 && /contraseña/i.test(e.message)) { state.reauth.error = e.message; }
    else if (e.faltan) { state.reauth = null; showToast('Faltan datos: ' + e.faltan.join(', '), true); }
    else { state.reauth = null; manejarErrorSesion(e); }
  }
  render();
}

// ----------------------------------------------------------- historial -----
function solapaHistorial(d) {
  const items = d.historial.map((h) => `<div class="hist-item ${esc(h.tipo)}">
    <div><b>${esc(h.evento)}</b></div>
    <div class="hint">${new Date(h.ts).toLocaleString('es-AR')} · ${esc(h.usuario)}</div>
    ${h.detalle ? `<div class="hint">${esc(h.detalle)}</div>` : ''}
  </div>`).join('');
  return `<div class="section-card"><div class="section-title"><i class="ti ti-history"></i> Historial de auditoría</div>
    ${items || '<div class="empty-state">Sin movimientos.</div>'}</div>${filaNav()}`;
}

// ---------------------------------------------------------------- varios ---
async function bajarPDF(id) {
  try {
    const res = await fetch(`/api/diagnosticos/${id}/pdf`, { headers: { Authorization: 'Bearer ' + state.token } });
    if (!res.ok) throw new Error('No se pudo generar el PDF');
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `diagnostico-ganaderia-${id}.pdf`;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch (e) { showToast(e.message, true); }
}

function showToast(msg, esError) {
  const t = document.getElementById('toast');
  t.innerHTML = `<i class="ti ${esError ? 'ti-alert-circle' : 'ti-device-floppy'}"></i> ${esc(msg)}`;
  t.className = 'show' + (esError ? ' error' : '');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { t.className = ''; }, esError ? 4500 : 1800);
}

// Exponer al HTML (los onclick del markup).
Object.assign(window, {
  entrar, cambiarClave, cerrarSesion, crearDiag, abrirDiag, irAHome, irSolapa,
  setCampo, setCampoYRedibujar, setChip, alternar, setTablaFija, agregarFila, quitarFila, setFila,
  subirArchivo, quitarArchivo, usarMiUbicacion, marcarPunto, deshacerPunto, borrarContorno, bajarKml,
  subirFoto, borrarFoto, pedirFirma, cancelarReauth, confirmarFirma, limpiarCanvas,
  generarInforme, guardarInforme, bajarPDF
});

render();
