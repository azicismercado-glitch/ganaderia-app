// ============================================================================
// Pantalla del diagnóstico. No tiene los campos escritos a mano: los dibuja
// recorriendo la definición que sirve el servidor en /form-bundle.js.
// Agregar un campo al formulario es tocar SOLO /form/definicion.js.
//
// Tampoco hay onclick/oninput dentro del HTML: los controles declaran su
// acción con data-ac y acá se engancha UN despachador (ver ACCIONES al
// final). Eso permite que la política de contenido bloquee los manejadores
// en línea, por donde entra la mayoría de los XSS.
// ============================================================================
'use strict';

const { DEF, MOTOR, PARAM, RENDER } = window.FORM;
const { SOLAPAS } = DEF;
const { escH, esc, ac, renderCampo, agruparEnFilas, panelAvisos } = RENDER;

const STAGES = ['borrador', 'firmado_tecnico', 'firmado_provincia', 'firmado_cfi'];
const STAGE_ROLE = ['tecnico', 'provincia', 'cfi'];
const SIG_LABELS = { tecnico: 'Técnico de campo', provincia: 'Responsable provincial', cfi: 'Técnico CFI' };

let state = {
  token: localStorage.getItem('token') || null,
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  view: 'home', diags: [], panel: [], filtros: { provincia: '', etapa: '', marca: '', q: '' }, currentId: null, currentDiag: null,
  activeTab: 'estab', loginError: '', cambioClaveError: '',
  reauth: null, visitaForm: null, toastTimer: null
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
    err.status = res.status; err.faltan = body && body.faltan; err.codigo = body && body.codigo;
    throw err;
  }
  return body;
}
function manejarErrorSesion(e) {
  if (e.status === 401) { cerrarSesion(); return true; }
  if (e.codigo === 'CAMBIAR_CLAVE') {
    guardarSesion(state.token, Object.assign({}, state.user, { debeCambiarClave: true }));
    render();
    return true;
  }
  showToast(e.message, true);
  return false;
}

// ------------------------------------------------------------- sesión ------
function guardarSesion(token, user) {
  state.token = token; state.user = user;
  localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user));
}
function cerrarSesion() {
  state.token = null; state.user = null; state.view = 'home';
  state.panel = []; state.diags = []; state.filtros = { provincia: '', etapa: '', marca: '', q: '' };
  state.currentDiag = null; state.currentId = null;
  darPorGuardado(); informePendiente = null;
  localStorage.removeItem('token'); localStorage.removeItem('user');
  render();
}

async function salir() { if (!state.currentDiag || await guardarAntesDeSalir()) cerrarSesion(); }

// -------------------------------------------------------------- render -----
// Al redibujar se rehacen los campos: si el técnico estaba escribiendo en uno,
// se le devuelve el cursor donde estaba.
function campoConFoco() {
  const el = document.activeElement;
  if (!el || !el.dataset || !el.dataset.ac || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return null;
  const sel = '[data-ac="' + CSS.escape(el.dataset.ac) + '"]' + ['k', 'i', 'sk', 'f', 'c'].filter((a) => el.dataset[a] !== undefined)
    .map((a) => `[data-${a}="${CSS.escape(el.dataset[a])}"]`).join('');
  let pos = null;
  try { pos = el.selectionStart; } catch (e) { /* los numéricos no tienen */ }
  return { sel, pos };
}
function devolverFoco(foco) {
  const el = foco && document.querySelector(foco.sel);
  if (!el) return;
  el.focus({ preventScroll: true });
  if (foco.pos !== null) { el.setSelectionRange(foco.pos, foco.pos); return; }
  // Un campo numérico no deja ubicar el cursor y al enfocarlo queda al
  // principio: se lo pasa un instante a texto para mandarlo al final.
  if (el.type === 'number') {
    el.type = 'text';
    el.setSelectionRange(el.value.length, el.value.length);
    el.type = 'number';
  }
}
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
  const conPanel = state.view === 'home' && vePanel();
  app.classList.toggle('ancho', conPanel);
  if (conPanel) {
    try { state.panel = await api('/panel'); } catch (e) { if (manejarErrorSesion(e)) return; }
    if (state.view !== 'home' || !state.user) return;
    root.innerHTML = pantallaPanel();
    pintarPanel();
  } else if (state.view === 'home') {
    try { state.diags = await api('/diagnosticos'); } catch (e) { if (manejarErrorSesion(e)) return; }
    if (state.view !== 'home') return; // se abrió un diagnóstico mientras cargaba la lista
    root.innerHTML = pantallaHome();
  } else {
    const foco = campoConFoco();
    root.innerHTML = pantallaDetalle();
    prepararCanvas();
    devolverFoco(foco);
  }
  document.getElementById('reauthOverlay').innerHTML = state.reauth ? overlayReauth() : '';
}

// ------------------------------------------------------------- login -------
function pantallaLogin() {
  return `<div class="login-screen"><div class="login-card">
    <h1>Diagnóstico de Ganadería Sostenible</h1>
    <p class="prog">Bovinos de carne — CFI</p>
    ${state.loginError ? `<div class="login-error">${esc(state.loginError)}</div>` : ''}
    <div class="field-group"><label>Usuario</label><input type="text" id="loginUser" autocomplete="username" data-enter="entrar"></div>
    <div class="field-group"><label>Contraseña</label><input type="password" id="loginPass" autocomplete="current-password" data-enter="entrar"></div>
    <button class="btn-login"${ac('entrar')}>Ingresar</button>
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
    <div class="field-group"><label>Repetí la contraseña nueva</label><input type="password" id="claveNueva2" autocomplete="new-password" data-enter="cambiarClave"></div>
    <button class="btn-login"${ac('cambiarClave')}>Guardar y entrar</button>
    <button class="btn-ghost" style="margin-top:8px"${ac('cerrarSesion')}>Salir</button>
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
  <button class="btn-ghost"${ac('salir')}><i class="ti ti-logout"></i> Salir</button>
</div>`;

// --------------------------------------------------------------- home ------
function pantallaHome() {
  const esTecnico = state.user.role === 'tecnico';
  const filas = state.diags.map((d) => `
    <div class="diag-card"${ac('abrirDiag', { id: d.id })}>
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
      ${esTecnico ? `<div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn-new"${ac('crearDiag')}><i class="ti ti-plus"></i> Nuevo diagnóstico</button>
        <label class="btn-new" style="cursor:pointer"><i class="ti ti-upload"></i> Importar sin conexión
          <input type="file" accept=".json,application/json" style="display:none"${ac('importarOffline')}>
        </label>
      </div>` : ''}
    </div>
    <div class="diag-list">${filas || '<div class="empty-state">Todavía no hay diagnósticos cargados.</div>'}</div>
    ${esTecnico ? `<div class="hint" style="margin-top:14px">
      ¿Vas a relevar sin señal? Bajate el
      <a href="/offline/diagnostico-offline.html" download><b>formulario para cargar sin conexión</b></a>
      y usalo en el celular. Después volvés acá y lo subís con "Importar sin conexión".
    </div>` : ''}
  </div>`;
}
// -------------------------------------------------------------- panel ------
// Pantalla de inicio de CFI y de solo lectura: todos los diagnósticos, con
// filtros. Los filtros se aplican acá, sobre lo que ya se trajo.
const vePanel = () => !!state.user && ['cfi', 'lector'].includes(state.user.role);
const ETAPAS = { borrador: 'Borrador', firmado_tecnico: 'Firmado por técnico', firmado_provincia: 'Firmado por provincia', firmado_cfi: 'Validado por CFI' };
const nombreEtapa = (e) => (e === 'firmado_provincia' && state.user.role === 'cfi' ? 'Esperan tu firma' : ETAPAS[e]);
const entero = (v) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('es-AR'));
const pesos = (v) => (v === null || v === undefined ? '—' : '$ ' + entero(v));
const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function filasPanel(sinEtapa) {
  const f = state.filtros, q = sinTildes(f.q).trim();
  return state.panel.filter((d) => (!f.provincia || (d.provincia || 'Sin provincia') === f.provincia)
    && (sinEtapa || !f.etapa || d.etapa === f.etapa)
    && (!f.marca || (f.marca === 'rojos' ? (d.rojos || []).length : f.marca === 'alertas' ? d.alertas.length : d.devuelto))
    && (!q || sinTildes([d.establecimiento, d.productor, d.deptoLocalidad, d.cuit].join(' ')).includes(q)));
}
function pantallaPanel() {
  const f = state.filtros;
  const provincias = [...new Set(state.panel.map((d) => d.provincia || 'Sin provincia'))].sort((a, b) => a.localeCompare(b, 'es'));
  if (f.provincia && !provincias.includes(f.provincia)) f.provincia = '';
  const opcion = (v, t, actual) => `<option value="${esc(v)}" ${v === actual ? 'selected' : ''}>${esc(t)}</option>`;
  return `<div class="content panel">
    <h2>Panel del programa</h2>
    <div class="panel-filtros">
      <select aria-label="Provincia"${ac('filtrarPanel', { k: 'provincia' })}>${opcion('', 'Todas las provincias', f.provincia)}${provincias.map((p) => opcion(p, p, f.provincia)).join('')}</select>
      <select aria-label="Etapa" id="panelEtapa"${ac('filtrarPanel', { k: 'etapa' })}>${opcion('', 'Todas las etapas', f.etapa)}${STAGES.map((e) => opcion(e, nombreEtapa(e), f.etapa)).join('')}</select>
      <select aria-label="Situación"${ac('filtrarPanel', { k: 'marca' })}>${opcion('', 'Cualquier situación', f.marca)}${opcion('rojos', 'Con datos en rojo', f.marca)}${opcion('alertas', 'Con alertas', f.marca)}${opcion('devuelto', 'Devueltos', f.marca)}</select>
      <input type="search" aria-label="Buscar" placeholder="Buscar establecimiento, productor o CUIT" value="${esc(f.q)}"${ac('filtrarPanel', { k: 'q' })}>
      <button class="btn-new"${ac('bajarExcel')}><i class="ti ti-download"></i> Bajar a Excel</button>
    </div>
    <div id="panelCuerpo"></div>
  </div>`;
}
function filtrarPanel(k, v) { state.filtros[k] = v; pintarPanel(); }
function filtrarEtapa(e) {
  state.filtros.etapa = state.filtros.etapa === e ? '' : e;
  document.getElementById('panelEtapa').value = state.filtros.etapa;
  pintarPanel();
}
function pintarPanel() {
  const cuerpo = document.getElementById('panelCuerpo');
  if (!cuerpo) return;
  const f = state.filtros, base = filasPanel(true), filas = filasPanel();
  const suma = (g, k) => g.reduce((s, d) => s + (d[k] || 0), 0);
  // Sin ningún monto cargado va una raya, no "$ 0".
  const pedido = (g) => pesos(g.some((d) => d.pedido !== null) ? suma(g, 'pedido') : null);
  const sinPct = filas.filter((d) => d.pedido === null && d.inversion !== null).length;
  const cuenta = (g, e) => g.filter((d) => d.etapa === e).length;

  const etapas = STAGES.map((e) => `<button class="panel-dato ${f.etapa === e ? 'activo' : ''}" aria-pressed="${f.etapa === e}"${ac('filtrarEtapa', { e })}>
    <span>${esc(nombreEtapa(e))}</span><b>${entero(cuenta(base, e))}</b></button>`).join('');

  const provincias = [...new Set(filas.map((d) => d.provincia || 'Sin provincia'))].sort((a, b) => a.localeCompare(b, 'es'));
  const porProvincia = provincias.length < 2 ? '' : `<div class="panel-titulo">Por provincia</div>
    <div class="table-scroll"><table class="panel-tabla"><thead><tr><th>Provincia</th>${STAGES.map((e) => `<th class="n">${esc(nombreEtapa(e))}</th>`).join('')}<th class="n">Total</th><th class="n">Superficie (ha)</th><th class="n">Monto pedido</th></tr></thead><tbody>
    ${provincias.map((p) => {
      const g = filas.filter((d) => (d.provincia || 'Sin provincia') === p);
      return `<tr><td>${esc(p)}</td>${STAGES.map((e) => `<td class="n">${cuenta(g, e) || '—'}</td>`).join('')}<td class="n"><b>${g.length}</b></td><td class="n">${entero(suma(g, 'superficieTotal'))}</td><td class="n">${pedido(g)}</td></tr>`;
    }).join('')}</tbody></table></div>`;

  const marca = (lista, clase, vacio) => (lista === null ? '<span class="hint">Sin umbrales</span>'
    : !lista.length ? vacio : `<span class="badge-pill ${clase}">${lista.length}</span> <span class="hint">${lista.map(esc).join(' · ')}</span>`);
  const tabla = filas.map((d) => `<tr class="panel-fila"${ac('abrirDiag', { id: d.id })}>
    <td><button class="panel-nombre"${ac('abrirDiag', { id: d.id })}>${esc(d.establecimiento || 'Sin nombre')}</button>
      <div class="hint">${esc([d.productor, d.deptoLocalidad].filter(Boolean).join(' · ') || 's/d')}</div></td>
    <td>${esc(d.provincia || '—')}</td>
    <td>${esc(ETAPAS[d.etapa])}<div class="hint">${d.devuelto ? '<b>Devuelto</b>' : d.completo + ' % completo'}</div></td>
    <td class="n">${entero(d.superficieTotal)}</td><td class="n">${entero(d.vacas)}</td>
    <td class="n">${d.carga === null ? '—' : d.carga.toLocaleString('es-AR', { minimumFractionDigits: 2 })}</td>
    <td class="n">${pesos(d.pedido)}${d.pedido === null && d.inversion !== null ? `<div class="hint">Inversión: ${pesos(d.inversion)}</div>` : ''}</td>
    <td class="ancha">${marca(d.rojos, 'danger', '—')}</td><td class="ancha">${marca(d.alertas, 'warn', '—')}</td>
  </tr>`).join('');

  cuerpo.innerHTML = `<div class="panel-datos">${etapas}</div>
    <div class="panel-resumen"><b>${entero(filas.length)}</b> ${filas.length === 1 ? 'diagnóstico' : 'diagnósticos'} · <b>${entero(suma(filas, 'superficieTotal'))}</b> ha · <b>${entero(suma(filas, 'vacas'))}</b> vacas · <b>${pedido(filas)}</b> pedidos${sinPct ? ` <span class="hint">(sin contar ${sinPct} con inversión cargada pero sin el % de financiamiento)</span>` : ''}</div>
    ${porProvincia}
    <div class="panel-titulo">Diagnósticos</div>
    ${filas.length ? `<div class="table-scroll"><table class="panel-tabla"><thead><tr><th>Establecimiento</th><th>Provincia</th><th>Etapa</th><th class="n">Superficie (ha)</th><th class="n">Vacas</th><th class="n">Carga (EV/ha)</th><th class="n">Monto pedido</th><th>En rojo</th><th>Alertas</th></tr></thead><tbody>${tabla}</tbody></table></div>`
    : `<div class="empty-state">${state.panel.length ? 'Ningún diagnóstico coincide con los filtros.' : 'Todavía no hay diagnósticos cargados.'}</div>`}`;
}
async function bajarExcel() {
  const ids = filasPanel().map((d) => d.id);
  if (!ids.length) { showToast('No hay diagnósticos para exportar.', true); return; }
  try {
    const res = await fetch('/api/panel/excel', { method: 'POST', body: JSON.stringify({ ids }),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.token } });
    if (res.status === 401) return cerrarSesion();
    if (!res.ok) throw new Error('No se pudo generar el Excel.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = `panel-ganaderia-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch (e) { showToast(e.message, true); }
}

async function crearDiag() {
  try {
    const d = await api('/diagnosticos', { method: 'POST' });
    darPorGuardado();
    state.currentDiag = d; state.currentId = d.id; state.view = 'detail'; state.activeTab = 'estab';
    render();
  } catch (e) { manejarErrorSesion(e); }
}
async function abrirDiag(id) {
  try {
    const d = await api('/diagnosticos/' + id);
    darPorGuardado();
    state.currentDiag = d; state.currentId = Number(id); state.view = 'detail'; state.activeTab = 'estab';
    render();
  } catch (e) { manejarErrorSesion(e); }
}
async function irAHome() {
  if (state.currentDiag && !(await guardarAntesDeSalir())) return;
  darPorGuardado(); informePendiente = null;
  state.view = 'home'; state.currentId = null; state.currentDiag = null; state.visitaForm = null;
  render();
}

// Importa el .json que exporta el formulario sin conexión. Las fotos y los
// adjuntos viajan en base64 adentro del archivo; los sube el servidor.
async function importarOffline(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  input.value = '';
  let payload;
  try {
    payload = JSON.parse(await f.text());
  } catch (e) {
    showToast('El archivo no se pudo leer. ¿Es el .json que exporta el formulario sin conexión?', true);
    return;
  }
  if (!payload || !payload.data) {
    showToast('El archivo no tiene datos de diagnóstico.', true);
    return;
  }
  showToast('Importando…');
  // Archivos exportados con una versión anterior pueden traer fotos enteras.
  for (const foto of (Array.isArray(payload.fotos) ? payload.fotos : [])) {
    const blob = foto && foto.dataUrl && RENDER.dataUrlABlob(foto.dataUrl);
    if (!blob) continue;
    const liviana = await RENDER.achicarImagen(blob, RENDER.LADO_FOTO);
    if (liviana !== blob) { foto.dataUrl = await RENDER.aDataUrl(liviana); foto.mimetype = 'image/jpeg'; }
  }
  try {
    const r = await api('/diagnosticos/import', { method: 'POST', body: JSON.stringify(payload) });
    const partes = [`Diagnóstico importado`];
    if (r.fotos) partes.push(`${r.fotos} foto${r.fotos > 1 ? 's' : ''}`);
    if (r.adjuntos) partes.push(`${r.adjuntos} adjunto${r.adjuntos > 1 ? 's' : ''}`);
    showToast(partes.join(' · '));
    if (r.avisos && r.avisos.length) setTimeout(() => showToast(r.avisos[0], true), 2200);
    await abrirDiag(r.id);
  } catch (e) { manejarErrorSesion(e); }
}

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
  MOTOR.congelar(d.data, d.calculos);
  if (puedeEditar()) {
    d.completeness = MOTOR.completeness(d.data, d.fotos.length);
    d.validacion = MOTOR.validar(d.data, d.fotos.length);
  }
  const vis = solapasVisibles();
  if (!vis.some((s) => s.id === state.activeTab)) state.activeTab = vis[0].id;

  const botones = vis.map((s) => {
    const c = d.completeness.secs[s.id];
    const punto = c ? `<span class="meter ${c.state}"></span>` : '';
    return `<button class="${state.activeTab === s.id ? 'active' : ''}"${ac('irSolapa', { tab: s.id })}>${punto}${esc(s.tituloCorto || s.titulo)}</button>`;
  }).join('');

  return `<div class="detail-bar">
      <button class="btn-ghost"${ac('irAHome')}><i class="ti ti-arrow-left"></i> Volver</button>
      <div><b>${esc(d.data.establecimiento || 'Sin nombre')}</b> <span class="badge-pill">${esc(d.stageLabel)}</span></div>
      <div style="display:flex;gap:6px">
        <button class="btn-ghost"${ac('bajarPDF', { id: d.id })}><i class="ti ti-file-type-pdf"></i> PDF</button>
      </div>
    </div>
    <div class="status-strip">
      <div class="bar-row"><div class="bar-track"><div class="bar-fill" style="width:${d.completeness.pct}%"></div></div>
      <span>${d.completeness.pct}% completo</span></div>
    </div>
    <div class="tabs">${botones}</div>
    <div class="content">${contenidoSolapa(d)}</div>`;
}
function irSolapa(id) { state.activeTab = id; render(); }

function filaNav() {
  const vis = solapasVisibles();
  const i = vis.findIndex((s) => s.id === state.activeTab);
  const prev = i > 0
    ? `<button class="nav-btn"${ac('irSolapa', { tab: vis[i - 1].id })}><i class="ti ti-chevron-left"></i> ${esc(vis[i - 1].tituloCorto || vis[i - 1].titulo)}</button>`
    : '<span></span>';
  const next = i < vis.length - 1
    ? `<button class="nav-btn primary"${ac('irSolapa', { tab: vis[i + 1].id })}>${esc(vis[i + 1].tituloCorto || vis[i + 1].titulo)} <i class="ti ti-chevron-right"></i></button>`
    : '<span></span>';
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

  const extra = solapa.especial === 'seguimiento' ? bloqueVisitas(d) : '';
  return bannerBloqueo() + panelAvisos(d) + grupos + extra + filaNav();
}

// ------------------------------------------------------------ guardado -----
// Lo que hay en pantalla manda: la respuesta del servidor nunca reemplaza los
// datos cargados. Cada cambio suma uno a "cambios"; "guardado" es hasta cuál
// llegó el servidor. Los guardados van de a uno, para que no lleguen cruzados.
let guardarTimer = null;
let cambios = 0;
let guardado = 0;
let envioEnCurso = null;
let otraVuelta = false;
const haySinGuardar = () => cambios !== guardado;
const darPorGuardado = () => { clearTimeout(guardarTimer); guardado = cambios; };
function programarGuardado() {
  cambios++;
  clearTimeout(guardarTimer);
  guardarTimer = setTimeout(guardarYa, 500);
}
// Manda lo pendiente. Devuelve true si al terminar quedó todo guardado.
function guardarYa() {
  clearTimeout(guardarTimer);
  if (envioEnCurso) { otraVuelta = true; return envioEnCurso; }
  if (!haySinGuardar() || !puedeEditar()) return Promise.resolve(true);
  envioEnCurso = enviarCambios().finally(() => { envioEnCurso = null; });
  return envioEnCurso;
}
async function enviarCambios() {
  const diag = state.currentDiag;
  try {
    do {
      otraVuelta = false;
      const hasta = cambios;
      const r = await api('/diagnosticos/' + diag.id + '/data', { method: 'PUT', body: JSON.stringify({ data: diag.data }) });
      guardado = hasta;
      delete r.data;
      Object.assign(diag, r);
    } while (otraVuelta && haySinGuardar());
    showToast('Borrador guardado');
    return true;
  } catch (e) {
    if (e.status && e.status < 500) { manejarErrorSesion(e); return false; }
    // Sin conexión o servidor caído: no se pierde nada mientras la página siga abierta.
    showToast('Todavía no se pudo guardar. Se reintenta solo, no cierres la página.', true);
    clearTimeout(guardarTimer);
    guardarTimer = setTimeout(guardarYa, 5000);
    return false;
  }
}
// Antes de dejar el diagnóstico. false = quedó algo sin guardar y no se sale.
async function guardarAntesDeSalir() {
  if (subiendo) { showToast('Esperá a que termine de subir la foto.', true); return false; }
  const ok = (await guardarYa()) && (await guardarInformeYa());
  return ok || confirm('Hay cambios que no se pudieron guardar. Si salís ahora se pierden. ¿Salir igual?');
}
window.addEventListener('beforeunload', (e) => {
  if (subiendo || haySinGuardar() || informePendiente !== null) { e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && state.currentDiag) { guardarYa(); guardarInformeYa(); }
});
// Para los cambios que muestran u ocultan campos: se redibuja en el acto, sin
// esperar al servidor.
function guardarYRedibujar() { cambios++; render(); return guardarYa(); }
// Actualiza totales y calculados sin rehacer el HTML (ver ACCIONES.change).
const refrescar = () => { if (state.currentDiag) RENDER.refrescarDerivados(document, dat()); };

// Campos de la raíz
function setCampo(k, v) { if (!puedeEditar()) return; dat()[k] = v; programarGuardado(); }
function setCampoYRedibujar(k, v) { if (!puedeEditar()) return; dat()[k] = v; guardarYRedibujar(); }
function setChip(k, v) {
  if (!puedeEditar()) return;
  dat()[k] = dat()[k] === v ? '' : v;   // tocar el chip elegido lo desmarca
  guardarYRedibujar();
}
function alternar(k, v) {
  if (!puedeEditar()) return;
  // Un diagnóstico viejo puede no tener la clave: sin este resguardo, el
  // click se cortaba en silencio.
  if (!Array.isArray(dat()[k])) dat()[k] = [];
  const a = dat()[k], i = a.indexOf(v);
  if (i >= 0) a.splice(i, 1); else a.push(v);
  guardarYRedibujar();
}

// Tablas
function setTablaFija(k, fila, col, valor, unaCol) {
  if (!puedeEditar()) return;
  if (!dat()[k] || typeof dat()[k] !== 'object') dat()[k] = {};
  if (unaCol) dat()[k][fila] = valor;
  else { if (!dat()[k][fila]) dat()[k][fila] = {}; dat()[k][fila][col] = valor; }
  programarGuardado();
}
function agregarFila(k) { if (!puedeEditar()) return; if (!Array.isArray(dat()[k])) dat()[k] = []; dat()[k].push({}); guardarYRedibujar(); }
function quitarFila(k, i) { if (!puedeEditar()) return; dat()[k].splice(i, 1); guardarYRedibujar(); }
function setFila(k, i, col, valor) {
  if (!puedeEditar()) return;
  if (!dat()[k][i]) dat()[k][i] = {};
  dat()[k][i][col] = valor;
  programarGuardado();
}
// Para las columnas de las que depende otra (la categoría del nomenclador,
// que manda sobre la subcategoría): al cambiarla hay que redibujar y limpiar
// la que colgaba de ella.
function setFilaYRedibujar(k, i, col, valor) {
  if (!puedeEditar()) return;
  if (!dat()[k][i]) dat()[k][i] = {};
  const fila = dat()[k][i];
  if (fila[col] !== valor) {
    const campo = campoPorClave(k);
    (campo && campo.columnas || []).forEach((col2) => { if (col2.depende === col) fila[col2.k] = ''; });
  }
  fila[col] = valor;
  guardarYRedibujar();
}
// Busca la definición de un campo por su clave (para saber qué columnas
// dependen de cuál).
function campoPorClave(k) {
  let found = null;
  MOTOR.recorrerCampos(dat(), (c) => { if (c.k === k) found = c; }, { soloVisibles: false });
  return found;
}
function setIndicador(i, col, valor) {
  if (!puedeEditar()) return;
  if (!dat().indicadores[i]) return;
  dat().indicadores[i][col] = valor;
  programarGuardado();
}

// Repetidores (ítems con sus propios campos, p. ej. los sitios de suelo)
const item = (k, i) => { if (!Array.isArray(dat()[k])) dat()[k] = []; if (!dat()[k][i]) dat()[k][i] = {}; return dat()[k][i]; };
function agregarItem(k) { if (!puedeEditar()) return; if (!Array.isArray(dat()[k])) dat()[k] = []; dat()[k].push({}); guardarYRedibujar(); }
function quitarItem(k, i) {
  if (!puedeEditar()) return;
  const fotos = MOTOR.fotosDeItems({ [k]: [dat()[k][i]] }).map((x) => x.foto);
  dat()[k].splice(i, 1);
  guardarYRedibujar().then((ok) => ok && borrarArchivosFoto(fotos));
}
function setCampoRep(k, i, sk, v) { if (!puedeEditar()) return; item(k, i)[sk] = v; programarGuardado(); }
function setCampoYRedibujarRep(k, i, sk, v) { if (!puedeEditar()) return; item(k, i)[sk] = v; guardarYRedibujar(); }
function setChipRep(k, i, sk, v) {
  if (!puedeEditar()) return;
  const it = item(k, i);
  it[sk] = it[sk] === v ? '' : v;
  guardarYRedibujar();
}
function alternarRep(k, i, sk, v) {
  if (!puedeEditar()) return;
  const it = item(k, i);
  if (!Array.isArray(it[sk])) it[sk] = [];
  const j = it[sk].indexOf(v);
  if (j >= 0) it[sk].splice(j, 1); else it[sk].push(v);
  guardarYRedibujar();
}

// ------------------------------------------------------------ archivos -----
function ponerArchivo(diag, ruta, archivo) {
  const { k, anidado } = RENDER.campoDeRuta(ruta);
  if (anidado) diag.data[k] = Object.assign({ puntos: [] }, diag.data[k] || {}, { [anidado]: archivo });
  else diag.data[k] = archivo;
  if (state.currentDiag === diag) guardarYRedibujar();
}
async function subirArchivo(ruta, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const diag = dg();
  try {
    showToast('Subiendo…');
    const liviano = await RENDER.achicarImagen(f, RENDER.LADO_DOCUMENTO);
    const fd = new FormData();
    fd.append('archivo', liviano, liviano === f ? f.name : f.name.replace(/\.[^.]+$/, '') + '.jpg');
    const r = await api(`/diagnosticos/${diag.id}/${ruta}`, { method: 'POST', body: fd });
    ponerArchivo(diag, ruta, r.archivo);
    showToast('Archivo cargado');
  } catch (e) { manejarErrorSesion(e); input.value = ''; }
}
async function quitarArchivo(ruta) {
  const diag = dg();
  try { await api(`/diagnosticos/${diag.id}/${ruta}`, { method: 'DELETE' }); ponerArchivo(diag, ruta, null); }
  catch (e) { manejarErrorSesion(e); }
}
// Trae fotos, visitas, firmas e historial. Si se está editando, los datos del
// formulario quedan como están en pantalla.
async function recargarDiag() {
  const diag = dg();
  try {
    const r = await api('/diagnosticos/' + diag.id);
    if (state.currentDiag !== diag) return;
    if (puedeEditar()) delete r.data;
    Object.assign(diag, r);
    render();
  } catch (e) { manejarErrorSesion(e); }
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
  try { const p = await gpsActual(); dat()[k] = `${p.lat}, ${p.lng}`; guardarYRedibujar(); }
  catch (e) { showToast(e.message, true); }
}
async function usarMiUbicacionRep(k, i, sk) {
  try { const p = await gpsActual(); item(k, i)[sk] = `${p.lat}, ${p.lng}`; guardarYRedibujar(); }
  catch (e) { showToast(e.message, true); }
}
async function marcarPunto(k) {
  try {
    const p = await gpsActual();
    const v = dat()[k] || { archivo: null, puntos: [] };
    v.puntos = (v.puntos || []).concat([p]);
    dat()[k] = v;
    guardarYRedibujar();
  } catch (e) { showToast(e.message, true); }
}
function deshacerPunto(k) { if (!puedeEditar()) return; dat()[k].puntos.pop(); guardarYRedibujar(); }
function borrarContorno(k) { if (!puedeEditar()) return; dat()[k].puntos = []; guardarYRedibujar(); }
function bajarKml(k) {
  const pts = (dat()[k] || {}).puntos || [];
  if (pts.length < 3) return;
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
      return `<div class="photo-slot filled">
        <img src="${esc(f.url)}" alt="Foto ${i + 1}">
        ${puedeEditar() ? `<button class="photo-remove"${ac('borrarFoto', { i })}>×</button>` : ''}
      </div>`;
    }
    return `<div class="photo-slot">
      <label style="display:block;text-align:center;cursor:pointer">
        <div class="hint">Foto ${i + 1}</div>
        <input type="file" accept="image/*" capture="environment" style="display:none" ${puedeEditar() ? '' : 'disabled'}${ac('subirFoto', { i })}>
        <i class="ti ti-camera-plus"></i>
      </label>
    </div>`;
  }).join('');
  return `<div class="section-card"><div class="section-title"><i class="ti ti-camera"></i> Fotos del establecimiento</div>
    <div class="hint" style="margin-bottom:8px">Hasta 6 fotos. Se guardan con las coordenadas del lugar donde se sacaron.</div>
    <div class="photo-grid">${slots}</div></div>`;
}
async function subirFoto(slot, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const diag = dg();
  try {
    showToast('Subiendo la foto…');
    const [liviana, p] = await Promise.all([RENDER.achicarImagen(f, RENDER.LADO_FOTO), gpsActual().catch(() => null)]);
    const fd = new FormData();
    fd.append('foto', liviana, 'foto.jpg');
    if (p) { fd.append('lat', p.lat); fd.append('lng', p.lng); }
    await api(`/diagnosticos/${diag.id}/fotos/${slot}`, { method: 'POST', body: fd });
    if (state.currentDiag === diag) await recargarDiag();
  } catch (e) { manejarErrorSesion(e); }
}
// --- fotos de los sitios (en el diagnóstico y en las visitas) ---
let subiendo = 0;
// Achica, sube y devuelve la foto lista para guardar en su lugar; null si falló.
async function subirFotoSuelta(input) {
  const f = input.files && input.files[0];
  if (!f) return null;
  subiendo++;
  try {
    showToast('Subiendo la foto…');
    const [liviana, p] = await Promise.all([RENDER.achicarImagen(f, RENDER.LADO_FOTO), gpsActual().catch(() => null)]);
    const fd = new FormData();
    fd.append('foto', liviana, 'foto.jpg');
    if (p) { fd.append('lat', p.lat); fd.append('lng', p.lng); }
    return (await api(`/diagnosticos/${state.currentId}/sitios/foto`, { method: 'POST', body: fd })).foto;
  } catch (e) { input.value = ''; manejarErrorSesion(e); return null; } finally { subiendo--; }
}
// Limpieza: si falla no pasa nada, la foto ya no está en ningún lado.
function borrarArchivosFoto(fotos) {
  const id = state.currentId;
  fotos.filter((f) => f && f.filename).forEach((f) => api(`/diagnosticos/${id}/sitios/foto?filename=${encodeURIComponent(f.filename)}`, { method: 'DELETE' }).catch(() => {}));
}
async function subirFotoSitio(k, i, sk, input) {
  if (!puedeEditar()) return;
  const it = item(k, i); // el sitio, no su número: puede cambiar mientras sube
  const foto = await subirFotoSuelta(input);
  if (!foto) return;
  it[sk] = foto;
  guardarYRedibujar();
}
function quitarFotoSitio(k, i, sk) {
  if (!puedeEditar()) return;
  const foto = item(k, i)[sk];
  item(k, i)[sk] = null;
  guardarYRedibujar().then((ok) => ok && borrarArchivosFoto([foto]));
}

async function borrarFoto(slot) {
  try { await api(`/diagnosticos/${state.currentId}/fotos/${slot}`, { method: 'DELETE' }); await recargarDiag(); }
  catch (e) { manejarErrorSesion(e); }
}

// --------------------------------------------------- visitas de seguimiento
// Se habilitan recién cuando CFI valida el diagnóstico. Van a una tabla
// aparte del servidor, nunca dentro del contenido firmado.
const indicadoresDeclarados = (d) => (d.data.indicadores || []).filter((i) => MOTOR.has(i.actual) || MOTOR.has(i.proyectada));
const fechaAR = (iso) => (iso ? String(iso).split('-').reverse().join('/') : '');

const FOTOS_SITIO = [['fotoPanoramica', 'Panorámica'], ['fotoSuelo', 'Suelo de cerca']];
const sitiosConNombre = (d) => (d.data.sitios || []).filter((s) => s && String(s.nombre || '').trim());
// Al lado de la foto original, la de la visita.
function parDeFotos(titulo, original, derecha) {
  return `<div class="hint"><b>${esc(titulo)}</b></div><div class="foto-par">
    <div><div class="hint">En el diagnóstico</div>${RENDER.widgetFoto(original, titulo + ' en el diagnóstico')}</div>
    <div><div class="hint">En esta visita</div>${derecha}</div></div>`;
}
function fotosDeVisita(d, v) {
  return (v.sitios || []).map((s) => FOTOS_SITIO.filter(([k]) => (s.fotos || {})[k]).map(([k, t]) => {
    const original = (sitiosConNombre(d).find((x) => x.nombre === s.nombre) || {})[k];
    return parDeFotos(`${s.nombre} — ${t}`, original, RENDER.widgetFoto(s.fotos[k], `${s.nombre} — ${t} en la visita`));
  }).join('')).join('');
}
function fotosFormVisita(d, f) {
  const sitios = sitiosConNombre(d);
  if (!sitios.length) return '';
  return `<div class="field-group"><label>Fotos de los sitios</label>
    <div class="hint" style="margin-bottom:6px">Sacá la misma foto, desde el mismo lugar, para comparar.</div>
    ${sitios.map((s, i) => FOTOS_SITIO.map(([k, t]) => parDeFotos(`${s.nombre} — ${t}`, s[k],
      RENDER.widgetFoto((f.fotos[s.nombre] || {})[k], `${s.nombre} — ${t}`, ac('subirFotoVisita', { i, sk: k }), ac('quitarFotoVisita', { i, sk: k })))).join('')).join('')}</div>`;
}
async function subirFotoVisita(i, sk, input) {
  const f = state.visitaForm, sitio = sitiosConNombre(dg())[i];
  if (!f || !sitio) return;
  const foto = await subirFotoSuelta(input);
  if (!foto) return;
  f.fotos[sitio.nombre] = Object.assign({}, f.fotos[sitio.nombre], { [sk]: foto });
  render();
}
function quitarFotoVisita(i, sk) {
  const f = state.visitaForm, sitio = sitiosConNombre(dg())[i];
  if (!f || !sitio) return;
  f.fotos[sitio.nombre] = Object.assign({}, f.fotos[sitio.nombre], { [sk]: null });
  render();
}

function bloqueVisitas(d) {
  const habilitado = d.docStatus === 'firmado_cfi';
  if (!habilitado) {
    return `<div class="section-card"><div class="section-title"><i class="ti ti-calendar-check"></i> Registro de visitas</div>
      <div class="hint">Se habilita cuando CFI valida el diagnóstico.</div></div>`;
  }
  const puedeCargar = state.user.role === 'tecnico';
  const lista = (d.visitas || []).map((v) => {
    const inds = (v.indicadores || []).map((i) => `<div class="resumen-kv">
      <span>${esc(i.indicador)}</span>
      <b>${esc(i.valor)}${i.unidad ? ' ' + esc(i.unidad) : ''}${i.proyectada ? ` · proyectado ${esc(i.proyectada)}` : ''}${i.logrado ? ` · ${esc(i.logrado)}` : ''}</b>
    </div>`).join('');
    return `<div class="rep-item">
      <div class="rep-head">
        <b>Visita del ${esc(fechaAR(v.fecha))}</b>
        ${puedeCargar ? `<span style="display:flex;gap:4px">
          <button type="button" class="row-remove"${ac('editarVisita', { id: v.id })}><i class="ti ti-pencil"></i></button>
          <button type="button" class="row-remove"${ac('borrarVisita', { id: v.id })}><i class="ti ti-trash"></i></button>
        </span>` : ''}
      </div>
      ${v.avanceObra != null ? `<div class="hint">Avance de obra: <b>${v.avanceObra}%</b></div>` : ''}
      ${inds}
      ${v.observaciones ? `<div class="hint">${esc(v.observaciones)}</div>` : ''}
      ${fotosDeVisita(d, v)}
      <div class="hint">Cargada por ${esc(v.usuario)}</div>
    </div>`;
  }).join('');

  const boton = puedeCargar && !state.visitaForm
    ? `<button type="button" class="add-row-btn"${ac('nuevaVisita')}><i class="ti ti-plus"></i> Registrar visita</button>` : '';

  return `<div class="section-card"><div class="section-title"><i class="ti ti-calendar-check"></i> Registro de visitas</div>
    ${lista || '<div class="empty-state">Todavía no hay visitas registradas.</div>'}
    ${state.visitaForm ? formularioVisita(d) : boton}
  </div>`;
}

function formularioVisita(d) {
  const f = state.visitaForm;
  const filas = indicadoresDeclarados(d).map((ind, i) => `<tr>
    <td style="min-width:150px">${esc(ind.indicador)}</td>
    <td style="white-space:nowrap">${esc(ind.proyectada || '—')}${ind.unidad ? ' ' + esc(ind.unidad) : ''}</td>
    <td><input type="text" value="${esc((f.valores || {})[ind.indicador] || '')}"${ac('setVisitaValor', { ind: ind.indicador })}></td>
  </tr>`).join('');

  return `<div class="rep-item">
    <div class="rep-head"><b>${f.id ? 'Editar visita' : 'Nueva visita'}</b></div>
    <div class="row2">
      <div class="field-group"><label>Fecha <span class="req">*</span></label>
        <input type="date" value="${esc(f.fecha)}"${ac('setVisita', { c: 'fecha' })}></div>
      <div class="field-group"><label>Avance de obra <span class="hint" style="font-weight:400">(%)</span></label>
        <input type="number" min="0" max="100" value="${esc(f.avanceObra)}"${ac('setVisita', { c: 'avanceObra' })}></div>
    </div>
    ${filas ? `<div class="field-group"><label>Valor real de cada indicador</label>
      <div class="table-scroll"><table>
        <thead><tr><th>Indicador</th><th>Proyectado</th><th>Valor real</th></tr></thead>
        <tbody>${filas}</tbody></table></div>
      <div class="hint">La comparación contra lo proyectado la calcula el servidor.</div></div>`
      : '<div class="hint">El diagnóstico no declaró indicadores de impacto, así que no hay nada que comparar.</div>'}
    ${fotosFormVisita(d, f)}
    <div class="field-group"><label>Observaciones</label>
      <textarea${ac('setVisita', { c: 'observaciones' })}>${esc(f.observaciones)}</textarea></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-primary"${ac('guardarVisita')}><i class="ti ti-device-floppy"></i> Guardar visita</button>
      <button class="btn btn-ghost"${ac('cancelarVisita')}>Cancelar</button>
    </div>
  </div>`;
}

const hoyISO = () => new Date().toISOString().slice(0, 10);
function nuevaVisita() {
  state.visitaForm = { id: null, fecha: hoyISO(), avanceObra: '', observaciones: '', valores: {}, fotos: {} };
  render();
}
function editarVisita(id) {
  const v = (dg().visitas || []).find((x) => String(x.id) === String(id));
  if (!v) return;
  const valores = {};
  (v.indicadores || []).forEach((i) => { valores[i.indicador] = i.valor; });
  state.visitaForm = {
    id: v.id, fecha: v.fecha, avanceObra: v.avanceObra == null ? '' : String(v.avanceObra),
    observaciones: v.observaciones || '', valores,
    fotos: Object.fromEntries((v.sitios || []).map((s) => [s.nombre, Object.assign({}, s.fotos)]))
  };
  render();
}
function cancelarVisita() { state.visitaForm = null; render(); }
function setVisita(campo, valor) { if (state.visitaForm) state.visitaForm[campo] = valor; }
function setVisitaValor(indicador, valor) {
  if (!state.visitaForm) return;
  state.visitaForm.valores = state.visitaForm.valores || {};
  state.visitaForm.valores[indicador] = valor;
}
async function guardarVisita() {
  const f = state.visitaForm;
  if (!f) return;
  if (subiendo) { showToast('Esperá a que termine de subir la foto.', true); return; }
  const cuerpo = {
    fecha: f.fecha, avanceObra: f.avanceObra, observaciones: f.observaciones,
    indicadores: Object.keys(f.valores || {}).map((k) => ({ indicador: k, valor: f.valores[k] })),
    sitios: Object.entries(f.fotos).filter(([, x]) => Object.values(x).some(Boolean)).map(([nombre, fotos]) => ({ nombre, fotos }))
  };
  try {
    const ruta = `/diagnosticos/${state.currentId}/seguimiento` + (f.id ? '/' + f.id : '');
    await api(ruta, { method: f.id ? 'PUT' : 'POST', body: JSON.stringify(cuerpo) });
    state.visitaForm = null;
    showToast('Visita guardada');
    await recargarDiag();
  } catch (e) { manejarErrorSesion(e); }
}
async function borrarVisita(id) {
  if (!confirm('¿Borrar esta visita?')) return;
  try {
    await api(`/diagnosticos/${state.currentId}/seguimiento/${id}`, { method: 'DELETE' });
    showToast('Visita borrada');
    await recargarDiag();
  } catch (e) { manejarErrorSesion(e); }
}

// ------------------------------------------------------------- resumen -----
function solapaResumen(d) {
  const data = d.data;
  const bloques = MOTOR.solapasVisibles(data).filter((s) => !s.especial && !s.pendiente).map((s) => {
    const filas = [];
    (s.grupos || []).filter((g) => MOTOR.visible(g, data)).forEach((g) => {
      (g.campos || []).filter((c) => MOTOR.visible(c, data) && c.tipo !== 'nota').forEach((c) => {
        const t = MOTOR.textoDe(c, data);
        if (!MOTOR.has(t)) return;
        const unidad = c.unidad && (c.tipo === 'numero' || c.tipo === 'calculado') ? ' ' + esc(c.unidad) : '';
        const marca = esc(MOTOR.marcaSemaforo(c, data));
        filas.push(`<div class="resumen-kv"><span>${esc(c.label)}</span><b>${esc(t)}${unidad}${marca}</b></div>`);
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
      <canvas id="canvas-${esc(rol)}" width="300" height="110" style="border:1px dashed var(--border);border-radius:8px;touch-action:none;width:100%"></canvas>
      <button type="button" class="add-row-btn"${ac('limpiarCanvas', { rol })}>Borrar firma</button>
      ${rol !== 'tecnico' ? `<textarea class="obs-textarea" id="obs-${esc(rol)}" placeholder="Observaciones (obligatorias para devolver)"></textarea>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <button class="btn btn-primary" ${bloqueado ? 'disabled' : ''}${ac('pedirFirma', { rol, accion: 'validar' })}><i class="ti ti-signature"></i> Firmar</button>
        ${rol !== 'tecnico' ? `<button class="btn btn-reject"${ac('pedirFirma', { rol, accion: 'rechazar' })}><i class="ti ti-arrow-back-up"></i> Devolver</button>` : ''}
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
    return d.informeConformidad
      ? `<div class="section-card"><div class="section-title"><i class="ti ti-file-certificate"></i> Conformidad Técnica</div>
          <div class="final-doc">${esc(d.informeConformidad)}</div></div>`
      : '';
  }
  return `<div class="section-card"><div class="section-title"><i class="ti ti-file-certificate"></i> Conformidad Técnica</div>
    <button class="generar-btn"${ac('generarInforme')}><i class="ti ti-wand"></i> Generar borrador automático</button>
    <textarea class="informe-textarea" id="informeTexto"${ac('guardarInforme')}>${esc(d.informeConformidad)}</textarea>
  </div>`;
}
async function generarInforme() {
  try {
    clearTimeout(informeTimer); informePendiente = null;
    const r = await api(`/diagnosticos/${state.currentId}/informe/generar`, { method: 'POST' });
    state.currentDiag.informeConformidad = r.informeConformidad;
    render();
  } catch (e) { manejarErrorSesion(e); }
}
let informeTimer = null;
let informePendiente = null; // texto que todavía no llegó al servidor
function guardarInforme(texto) {
  state.currentDiag.informeConformidad = texto;
  informePendiente = texto;
  clearTimeout(informeTimer);
  informeTimer = setTimeout(guardarInformeYa, 600);
}
async function guardarInformeYa() {
  clearTimeout(informeTimer);
  if (informePendiente === null || !state.currentId) return true;
  const texto = informePendiente;
  try {
    await api(`/diagnosticos/${state.currentId}/informe`, { method: 'PUT', body: JSON.stringify({ texto }) });
    if (informePendiente === texto) informePendiente = null;
    return true;
  } catch (e) { manejarErrorSesion(e); return false; }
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
  if (accion === 'validar' && rol === 'cfi' && !String(dg().informeConformidad || '').trim()) {
    showToast('Falta redactar la Conformidad Técnica antes de validar.', true); return;
  }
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
    <input type="password" id="reauthPass" autocomplete="current-password" data-enter="confirmarFirma">
    <div class="reauth-actions">
      <button class="btn btn-ghost"${ac('cancelarReauth')}>Cancelar</button>
      <button class="btn btn-primary"${ac('confirmarFirma')}>Confirmar</button>
    </div>
  </div></div>`;
}
async function confirmarFirma() {
  const r = state.reauth;
  if (!r) return;
  const password = document.getElementById('reauthPass').value;
  if (subiendo) { showToast('Esperá a que termine de subir la foto.', true); return; }
  // Se firma lo que está en pantalla: lo pendiente tiene que llegar antes.
  if (!(await guardarYa()) || !(await guardarInformeYa())) return;
  let geo = 'Sin geolocalización';
  try { const p = await gpsActual(); geo = `${p.lat}, ${p.lng}`; } catch (e) { /* firmar sin GPS es válido */ }
  try {
    state.currentDiag = await api(`/diagnosticos/${state.currentId}/firmar`, {
      method: 'POST',
      body: JSON.stringify({ action: r.accion, password, observaciones: r.observaciones, signatureImage: r.imagen, geo })
    });
    darPorGuardado();
    state.reauth = null;
    showToast(r.accion === 'validar' ? 'Diagnóstico firmado' : 'Diagnóstico devuelto');
  } catch (e) {
    if (e.status === 401 && /contraseña/i.test(e.message)) state.reauth.error = e.message;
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
    if (!(await guardarYa())) return;
    const res = await fetch(`/api/diagnosticos/${id}/pdf`, { headers: { Authorization: 'Bearer ' + state.token } });
    if (!res.ok) throw new Error('No se pudo generar el PDF');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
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

// ============================================================================
// ACCIONES — qué hace cada data-ac. Un solo escuchador por tipo de evento.
// ============================================================================
const num = (x) => Number(x);
const ACCIONES = {
  click: {
    entrar, cambiarClave, cerrarSesion, salir, crearDiag, irAHome, cancelarReauth, confirmarFirma, generarInforme,
    abrirDiag: (p) => abrirDiag(num(p.id)),
    irSolapa: (p) => irSolapa(p.tab),
    bajarExcel, filtrarEtapa: (p) => filtrarEtapa(p.e),
    bajarPDF: (p) => bajarPDF(num(p.id)),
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
    borrarFoto: (p) => borrarFoto(num(p.i)),
    quitarFotoSitio: (p) => quitarFotoSitio(p.k, num(p.i), p.sk),
    quitarFotoVisita: (p) => quitarFotoVisita(num(p.i), p.sk),
    limpiarCanvas: (p) => limpiarCanvas(p.rol),
    pedirFirma: (p) => pedirFirma(p.rol, p.accion),
    nuevaVisita, cancelarVisita, guardarVisita,
    editarVisita: (p) => editarVisita(p.id),
    borrarVisita: (p) => borrarVisita(p.id)
  },
  // Mientras se tipea se guarda y se refrescan totales y calculados en el
  // lugar. Es barato: no rehace el HTML, solo reescribe unos pocos nodos.
  input: {
    filtrarPanel: (p, el) => filtrarPanel(p.k, el.value),
    setCampo: (p, el) => { setCampo(p.k, el.value); refrescar(); },
    setCampoRep: (p, el) => { setCampoRep(p.k, num(p.i), p.sk, el.value); refrescar(); },
    setTablaFija: (p, el) => { setTablaFija(p.k, p.f, p.c, el.value, p.una === '1'); refrescar(); },
    setFila: (p, el) => { setFila(p.k, num(p.i), p.c, el.value); refrescar(); },
    setIndicador: (p, el) => setIndicador(num(p.i), p.c, el.value),
    setVisita: (p, el) => setVisita(p.c, el.value),
    setVisitaValor: (p, el) => setVisitaValor(p.ind, el.value),
    guardarInforme: (p, el) => guardarInforme(el.value)
  },
  // "change" salta al salir del campo (o al elegir en un select): ahí se
  // redibuja, para que los totales y los campos calculados se actualicen.
  // Mientras se tipea solo se guarda, así no se pierde el foco.
  //
  // Al salir de un campo de texto NO se redibuja toda la pantalla: solo se
  // actualizan los totales y los calculados, en el lugar. Si se redibujara,
  // el elemento donde el técnico acaba de hacer clic quedaría desprendido y
  // se perdería el clic, o lo que ya estaba tipeando en el campo siguiente.
  // Los selects sí redibujan, porque pueden cambiar qué campos se muestran.
  change: {
    setCampoYRedibujar: (p, el) => setCampoYRedibujar(p.k, el.value),
    setCampoYRedibujarRep: (p, el) => setCampoYRedibujarRep(p.k, num(p.i), p.sk, el.value),
    setCampo: (p, el) => { setCampo(p.k, el.value); refrescar(); },
    setCampoRep: (p, el) => { setCampoRep(p.k, num(p.i), p.sk, el.value); refrescar(); },
    setTablaFija: (p, el) => { setTablaFija(p.k, p.f, p.c, el.value, p.una === '1'); refrescar(); },
    setFila: (p, el) => { setFila(p.k, num(p.i), p.c, el.value); refrescar(); },
    setFilaYRedibujar: (p, el) => setFilaYRedibujar(p.k, num(p.i), p.c, el.value),
    setIndicador: (p, el) => setIndicador(num(p.i), p.c, el.value),
    setVisita: (p, el) => setVisita(p.c, el.value),
    subirArchivo: (p, el) => subirArchivo(p.ruta, el),
    subirFoto: (p, el) => subirFoto(num(p.i), el),
    subirFotoSitio: (p, el) => subirFotoSitio(p.k, num(p.i), p.sk, el),
    subirFotoVisita: (p, el) => subirFotoVisita(num(p.i), p.sk, el),
    importarOffline: (p, el) => importarOffline(el)
  },
  enter: { entrar, cambiarClave, confirmarFirma }
};
RENDER.despachador(document, ACCIONES);

render();
