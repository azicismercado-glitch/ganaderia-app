// ============================================================================
// DIBUJO DE LOS CAMPOS — compartido por la app y por el formulario offline.
// ============================================================================
// Las dos pantallas generan el MISMO HTML a partir de la misma definición.
// Lo único que cambia es quién implementa las acciones (setCampo, alternar,
// subirArchivo, ...): la app las manda al servidor y el offline las guarda en
// el navegador. Acá sólo se arma el HTML.
//
// NADA de onclick/oninput dentro del HTML: cada control declara qué acción
// dispara con atributos data-ac/data-k/..., y cada pantalla engancha UN solo
// escuchador por tipo de evento (ver despachador() más abajo). Así la política
// de contenido puede bloquear los manejadores en línea (script-src-attr
// 'none'), que es por donde entra la mayoría de los XSS.
// ============================================================================

const MOTOR = require('./motor');

function escH(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const esc = escH;

// "editable" lo fija cada pantalla: la app según el estado del diagnóstico y
// el rol; el offline siempre en true.
let editable = true;
const setEditable = (v) => { editable = !!v; };
const puedeEditar = () => editable;

const rutaDe = (k) => k.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
// El camino inverso: de la ruta de un adjunto al campo donde se guarda.
function campoDeRuta(ruta) {
  let anidado = null, r = ruta;
  if (r.endsWith('-kmz')) { anidado = 'archivo'; r = r.slice(0, -4); }
  return { k: r.replace(/-([a-z])/g, (m, c) => c.toUpperCase()), anidado };
}

// ============================================================================
// IMÁGENES — una foto de celular pesa de 3 a 8 MB y alcanza con mucho menos.
// ============================================================================
const aDataUrl = (blob) => new Promise((ok, mal) => {
  const fr = new FileReader();
  fr.onload = () => ok(fr.result);
  fr.onerror = () => mal(new Error('No se pudo leer el archivo.'));
  fr.readAsDataURL(blob);
});
function dataUrlABlob(dataUrl) {
  const m = /^data:([^;,]*)[^,]*;base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
}
// Achica una imagen para que el lado mayor no pase de "lado" píxeles. Si no
// es una imagen, ya es liviana o el navegador no la entiende, vuelve igual.
function achicarImagen(archivo, lado) {
  if (!/^image\//.test(archivo.type) || archivo.size < 400 * 1024) return Promise.resolve(archivo);
  return new Promise((ok) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    const listo = (r) => { URL.revokeObjectURL(url); ok(r && r.size < archivo.size ? r : archivo); };
    img.onerror = () => listo(null);
    img.onload = () => {
      try {
        const f = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(listo, 'image/jpeg', 0.8);
      } catch (e) { listo(null); }
    };
    img.src = url;
  });
}
const LADO_FOTO = 1600;      // fotos del establecimiento
const LADO_DOCUMENTO = 2400; // análisis y presupuestos fotografiados: que se lean

// Arma los atributos de una acción: ac('setChip',{k:'x',v:'Sí'}) produce
// ' data-ac="setChip" data-k="x" data-v="Sí"'. Todo escapado.
function ac(nombre, args) {
  let s = ` data-ac="${esc(nombre)}"`;
  for (const k in (args || {})) {
    const v = args[k];
    if (v === undefined || v === null || v === '') continue;
    s += ` data-${esc(k)}="${esc(v)}"`;
  }
  return s;
}

// ============================================================================
// DESPACHADOR — lo usan las dos pantallas.
// ============================================================================
// acciones = { click: {...}, input: {...}, change: {...}, enter: {...} }
// Cada manejador recibe (datos, elemento, evento), donde "datos" es el
// dataset del elemento (data-k -> datos.k, data-i -> datos.i, ...).
function despachador(raiz, acciones) {
  const enganchar = (evento, mapa) => {
    raiz.addEventListener(evento, (ev) => {
      const el = ev.target.closest('[data-ac]');
      if (!el || !raiz.contains(el)) return;
      const fn = mapa[el.dataset.ac];
      if (!fn) return;
      if (evento === 'click') ev.preventDefault();
      fn(el.dataset, el, ev);
    });
  };
  enganchar('click', acciones.click || {});
  enganchar('input', acciones.input || {});
  enganchar('change', acciones.change || {});

  // Enter en los campos de login y similares: data-enter="nombreDeAccion".
  raiz.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const el = ev.target.closest('[data-enter]');
    if (!el) return;
    const fn = (acciones.enter || {})[el.dataset.enter];
    if (!fn) return;
    ev.preventDefault();
    fn(el.dataset, el, ev);
  });
}

// ============================================================================
// UN CAMPO
// ============================================================================
// c    definición del campo
// d    los datos completos del diagnóstico (para las condiciones)
// ctx  si el campo vive dentro de un repetidor: { k, i, item }
const htmlSemaforo = (s) => (s
  ? `<div class="semaforo sem-${s.color}"><b>${s.color[0].toUpperCase() + s.color.slice(1)}</b> · umbral de ${esc(s.provincia)} (${esc(s.detalle)})</div>` : '');

function renderCampo(c, d, ctx) {
  const dis = puedeEditar() ? '' : 'disabled';
  const req = c.firma ? ' <span class="req">*</span>' : '';
  const hint = c.hint ? `<div class="hint">${esc(c.hint)}</div>` : '';
  const unidadEnLabel = c.unidad && c.tipo === 'numero' ? ` <span class="hint" style="font-weight:400">(${esc(c.unidad)})</span>` : '';
  const label = `<label>${esc(c.label)}${req}${unidadEnLabel}</label>`;
  // Hueco del semáforo: siempre está, aunque vacío, para poder completarlo
  // mientras se escribe sin rehacer la pantalla.
  const sem = c.semaforo
    ? `<div data-sem="${esc(c.k)}"${ctx ? ` data-sem-rep="${esc(ctx.k)}" data-sem-i="${esc(ctx.i)}"` : ''}>${htmlSemaforo(MOTOR.semaforoDe(c, d, ctx && ctx.item))}</div>` : '';
  const envolver = (dentro) => `<div class="field-group">${label}${dentro}${sem}${hint}</div>`;

  // Dentro de un repetidor el valor vive en el ítem y las acciones llevan
  // índice; fuera, en la raíz de los datos.
  const dentroRep = !!ctx;
  const base = dentroRep ? { k: ctx.k, i: ctx.i, sk: c.k } : { k: c.k };
  const v = dentroRep ? (ctx.item || {})[c.k] : d[c.k];
  const A = (accion, extra) => ac(dentroRep ? accion + 'Rep' : accion, Object.assign({}, base, extra));
  const detalleOtro = dentroRep ? (ctx.item || {})[c.k + 'OtroDetalle'] : d[c.k + 'OtroDetalle'];
  const Aotro = () => (dentroRep
    ? ac('setCampoRep', { k: ctx.k, i: ctx.i, sk: c.k + 'OtroDetalle' })
    : ac('setCampo', { k: c.k + 'OtroDetalle' }));

  switch (c.tipo) {
    case 'texto':
      return envolver(`<input type="text" value="${esc(v)}" ${dis} placeholder="${esc(c.placeholder || '')}"${A('setCampo')}>`);

    case 'textoLargo':
      return envolver(`<textarea ${dis}${A('setCampo')}>${esc(v)}</textarea>`);

    case 'numero':
      return envolver(`<input type="number" step="any" value="${esc(v)}" ${dis}${A('setCampo')}>`);

    case 'fecha':
      return envolver(`<input type="date" value="${esc(v)}" ${dis}${A('setCampo')}>`);

    case 'indicadores': return envolver(grillaIndicadores(c, d));

    case 'calculado': {
      const calc = MOTOR.valorDe(c, d, ctx && ctx.item);
      const marca = ` data-calc="${esc(c.k)}"` + (dentroRep ? ` data-calc-rep="${esc(ctx.k)}" data-calc-i="${esc(ctx.i)}"` : '');
      return envolver(`<input type="text" value="${esc(calc ? calc + (c.unidad ? ' ' + c.unidad : '') : '—')}" disabled${marca}>`);
    }

    case 'sino':
      return envolver(`<div class="chip-group">${['Sí', 'No'].map((o) => chip(v, o, A('setChip', { v: o }))).join('')}</div>`);

    case 'sinoNc':
      return envolver(`<div class="chip-group">${['Sí', 'No', 'No corresponde'].map((o) => chip(v, o, A('setChip', { v: o }))).join('')}</div>`);

    case 'lista': {
      const sel = `<select ${dis}${A('setCampoYRedibujar')}>
        <option value="">Elegir…</option>
        ${(c.opciones || []).map((o) => `<option value="${esc(o)}" ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      </select>`;
      const otro = c.otro && /^otr[ao]$/i.test(String(v || ''))
        ? `<input type="text" style="margin-top:6px" placeholder="Detalle" value="${esc(detalleOtro)}" ${dis}${Aotro()}>` : '';
      return envolver(sel + otro);
    }

    case 'multi': {
      const arrv = Array.isArray(v) ? v : [];
      const chips = `<div class="chip-group">${(c.opciones || []).map((o) =>
        `<div class="chip ${arrv.includes(o) ? 'selected' : ''} ${puedeEditar() ? '' : 'disabled'}"${puedeEditar() ? A('alternar', { v: o }) : ''}>${esc(o)}</div>`).join('')}</div>`;
      const otro = c.otro && arrv.some((x) => /^otr[ao]$/i.test(x))
        ? `<input type="text" style="margin-top:6px" placeholder="Detalle" value="${esc(detalleOtro)}" ${dis}${Aotro()}>` : '';
      return envolver(chips + otro);
    }

    case 'coordenadas':
      return envolver(`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input type="text" style="flex:1;min-width:170px" value="${esc(v)}" ${dis} placeholder="${esc(c.placeholder || 'Ej: -31.4201, -64.1888')}"${A('setCampo')}>
        ${puedeEditar() ? `<button type="button" class="add-row-btn" style="margin:0"${A('usarMiUbicacion')}><i class="ti ti-current-location"></i> Usar mi ubicación</button>` : ''}
      </div>`);

    case 'tablaFija': return envolver(tablaFija(c, d));
    case 'tablaDinamica': return envolver(tablaDinamica(c, d));
    case 'repetidor': return repetidor(c, d);
    case 'foto': return envolver(widgetFoto(v, c.label, puedeEditar() && ac('subirFotoSitio', base), puedeEditar() && ac('quitarFotoSitio', base)));
    case 'contorno': return envolver(widgetContorno(c, d));
    case 'archivo': return envolver(widgetArchivo(c, d));
    case 'nota': return `<div class="hint" style="margin:6px 0">${esc(c.label)}</div>`;

    default:
      return envolver(`<input type="text" value="${esc(v)}" ${dis}${A('setCampo')}>`);
  }
}

// chip(valorActual, valorDeEsteChip, atributosDeAccion) — el orden importa:
// invertir valor y etiqueta hacía que una opción nunca se reconociera como
// elegida.
function chip(actual, valor, attrs) {
  const sel = actual === valor;
  return `<div class="chip ${sel ? 'selected' : ''} ${puedeEditar() ? '' : 'disabled'}"${puedeEditar() ? attrs : ''}>${esc(valor)}</div>`;
}

function tablaFija(c, d) {
  const dis = puedeEditar() ? '' : 'disabled';
  const cols = c.columnas || [];
  const valores = d[c.k] || {};
  const unaCol = cols.length === 1;
  const filas = (c.filas || []).map((f) => {
    const celdas = cols.map((col) => {
      const val = unaCol ? valores[f] : (valores[f] || {})[col.k];
      const attrs = ac('setTablaFija', { k: c.k, f, c: col.k, una: unaCol ? '1' : '' });
      return `<td><input type="${col.tipo === 'numero' ? 'number' : 'text'}" step="any" value="${esc(val)}" ${dis}${attrs}></td>`;
    }).join('');
    return `<tr><td style="min-width:130px">${esc(MOTOR.etiquetaFila(c, f))}</td>${celdas}</tr>`;
  }).join('');
  let total = '';
  if (c.totalizar) {
    const suma = (c.filas || []).reduce((s, f) => s + (Number(unaCol ? valores[f] : (valores[f] || {})[cols[0].k]) || 0), 0);
    total = `<div class="hint" style="margin-top:4px" data-total-fija="${esc(c.k)}"><b>Total: ${suma.toLocaleString('es-AR')} ${esc(cols[0].unidad || '')}</b></div>`;
  }
  return `<div class="table-scroll"><table><thead><tr><th></th>${cols.map((col) => `<th>${esc(col.label)}</th>`).join('')}</tr></thead>
    <tbody>${filas}</tbody></table></div>${total}`;
}

function tablaDinamica(c, d) {
  const dis = puedeEditar() ? '' : 'disabled';
  const cols = c.columnas || [];
  const filas = d[c.k] || [];
  const cuerpo = filas.map((f, i) => {
    const celdas = cols.map((col) => {
      // Hay que redibujar al cambiar una columna dependiente (la subcategoría
      // del nomenclador) y también la columna de la que esa depende (la
      // categoría): si no, al elegir la categoría la subcategoría se queda
      // vacía porque nadie recalcula sus opciones.
      const dependiente = col.tipo === 'listaDependiente';
      const mandaSobreOtra = cols.some((o) => o.depende === col.k);
      const attrs = ac(dependiente || mandaSobreOtra ? 'setFilaYRedibujar' : 'setFila', { k: c.k, i, c: col.k });
      if (col.tipo === 'lista' || dependiente) {
        const opciones = dependiente
          ? (col.opcionesPor ? col.opcionesPor(f[col.depende]) : [])
          : (col.opciones || []);
        const vacio = dependiente && !opciones.length;
        return `<td><select ${dis || (vacio ? 'disabled' : '')}${attrs}>
          <option value="">${vacio ? 'Elegí la categoría' : 'Elegir…'}</option>
          ${opciones.map((o) => `<option value="${esc(o)}" ${f[col.k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
        </select></td>`;
      }
      if (col.tipo === 'fecha') {
        return `<td><input type="date" value="${esc(f[col.k])}" ${dis}${attrs}></td>`;
      }
      return `<td><input type="${col.tipo === 'numero' ? 'number' : 'text'}" step="any" value="${esc(f[col.k])}" ${dis}${attrs}></td>`;
    }).join('');
    const quitar = puedeEditar()
      ? `<td><button type="button" class="row-remove" title="Quitar" aria-label="Quitar"${ac('quitarFila', { k: c.k, i })}>×</button></td>` : '';
    return `<tr>${celdas}${quitar}</tr>`;
  }).join('');
  const agregar = puedeEditar()
    ? `<button type="button" class="add-row-btn"${ac('agregarFila', { k: c.k })}><i class="ti ti-plus"></i> Agregar ${esc(c.etiquetaFila || 'fila')}</button>` : '';
  let total = '';
  if (c.totalColumna || c.totalProducto) {
    const suma = filas.reduce((acc, f) => acc + (c.totalProducto
      ? (Number(f[c.totalProducto[0]]) || 0) * (Number(f[c.totalProducto[1]]) || 0)
      : (Number(f[c.totalColumna]) || 0)), 0);
    total = `<div class="hint" style="margin-top:4px" data-total-dyn="${esc(c.k)}">${suma ? `<b>${esc(c.totalEtiqueta || 'Total')}: ${plata(suma)}</b>` : ''}</div>`;
  }
  return `<div class="table-scroll"><table><thead><tr>${cols.map((col) => `<th>${esc(col.label)}</th>`).join('')}${puedeEditar() ? '<th></th>' : ''}</tr></thead>
    <tbody>${cuerpo || `<tr><td colspan="${cols.length + 1}" class="hint">Sin filas cargadas.</td></tr>`}</tbody></table></div>${total}${agregar}`;
}

const plata = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 });

// Grilla de indicadores de impacto: una fila por indicador, con la situación
// actual y la proyectada. Son los que después compara cada visita de
// seguimiento, por eso la lista es fija y sale de parametros.js.
function grillaIndicadores(c, d) {
  const dis = puedeEditar() ? '' : 'disabled';
  const filas = (d[c.k] || []).map((ind, i) => `<tr>
    <td style="min-width:150px">${esc(ind.indicador)}</td>
    <td style="white-space:nowrap">${esc(ind.unidad || '')}</td>
    <td><input type="text" value="${esc(ind.actual)}" ${dis}${ac('setIndicador', { i, c: 'actual' })}></td>
    <td><input type="text" value="${esc(ind.proyectada)}" ${dis}${ac('setIndicador', { i, c: 'proyectada' })}></td>
    <td><input type="text" value="${esc(ind.obs)}" ${dis}${ac('setIndicador', { i, c: 'obs' })}></td>
  </tr>`).join('');
  return `<div class="table-scroll"><table>
    <thead><tr><th>Indicador</th><th>Unidad</th><th>Actual</th><th>Proyectada</th><th>Observaciones</th></tr></thead>
    <tbody>${filas}</tbody></table></div>`;
}

// Repetidor: una tarjeta por ítem, cada una con sus propios campos. Se usa
// para los sitios de observación de suelo y vegetación, donde cada sitio
// lleva su propio juego completo de indicadores.
function repetidor(c, d) {
  const items = Array.isArray(d[c.k]) ? d[c.k] : [];
  const tarjetas = items.map((item, i) => {
    const campos = agruparEnFilas(
      (c.campos || []).filter((sc) => (typeof sc.cuando === 'function' ? sc.cuando(d, item) : true)),
      d, { k: c.k, i, item }
    );
    const titulo = item[c.campoTitulo || 'nombre'] || `${c.etiquetaItem || 'Ítem'} ${i + 1}`;
    const quitar = puedeEditar()
      ? `<button type="button" class="row-remove" title="Quitar" aria-label="Quitar"${ac('quitarItem', { k: c.k, i })}>×</button>` : '';
    return `<div class="rep-item">
      <div class="rep-head"><b>${esc(titulo)}</b>${quitar}</div>
      ${campos}
    </div>`;
  }).join('');
  const agregar = puedeEditar()
    ? `<button type="button" class="add-row-btn"${ac('agregarItem', { k: c.k })}><i class="ti ti-plus"></i> Agregar ${esc(c.etiquetaItem || 'ítem')}</button>` : '';
  const vacio = items.length ? '' : `<div class="empty-state">Todavía no hay ${esc((c.etiquetaItem || 'ítem') + 's')} cargados.</div>`;
  return `<div class="field-group">
    <label>${esc(c.label)}${c.firma ? ' <span class="req">*</span>' : ''}</label>
    ${c.hint ? `<div class="hint">${esc(c.hint)}</div>` : ''}
    ${vacio}${tarjetas}${agregar}
  </div>`;
}

// Una foto suelta: la imagen con su botón de quitar, o el lugar para cargarla.
// "subir" y "quitar" son los atributos de acción; vacíos = solo lectura.
function widgetFoto(foto, nombre, subir, quitar) {
  if (foto && foto.url) {
    const img = `<img src="${esc(foto.url)}" alt="${esc(nombre)}" loading="lazy">`;
    return `<div class="foto-sitio llena">${/^https:/.test(foto.url) ? `<a href="${esc(foto.url)}" target="_blank" rel="noopener">${img}</a>` : img}
      ${quitar ? `<button type="button" class="photo-remove" title="Quitar" aria-label="Quitar ${esc(nombre)}"${quitar}>×</button>` : ''}</div>`;
  }
  if (!subir) return '<div class="foto-sitio"><span class="hint">Sin foto</span></div>';
  return `<label class="foto-sitio"><span>Sacar o elegir foto</span><input type="file" accept="image/*" aria-label="${esc(nombre)}"${subir}></label>`;
}

function widgetArchivo(c, d) {
  const a = d[c.k];
  if (a && a.url) {
    return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <a href="${esc(a.url)}" target="_blank" rel="noopener"><i class="ti ti-paperclip"></i> ${esc(a.originalName || 'Ver archivo')}</a>
      ${puedeEditar() ? `<button type="button" class="add-row-btn" style="margin:0"${ac('quitarArchivo', { ruta: rutaDe(c.k) })}>Quitar</button>` : ''}
    </div>`;
  }
  const acepta = c.acepta === 'kmz' ? '.kmz,.kml' : 'image/*,application/pdf';
  return `<input type="file" accept="${acepta}" ${puedeEditar() ? '' : 'disabled'}${ac('subirArchivo', { ruta: rutaDe(c.k) })}>`;
}

function widgetContorno(c, d) {
  const val = d[c.k] || { archivo: null, puntos: [] };
  const pts = val.puntos || [];
  const archivo = val.archivo
    ? `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <a href="${esc(val.archivo.url)}" target="_blank" rel="noopener"><i class="ti ti-map-pin"></i> ${esc(val.archivo.originalName || 'Ver archivo')}</a>
        ${puedeEditar() ? `<button type="button" class="add-row-btn" style="margin:0"${ac('quitarArchivo', { ruta: rutaDe(c.k) + '-kmz' })}>Quitar</button>` : ''}
      </div>`
    : `<input type="file" accept=".kmz,.kml" ${puedeEditar() ? '' : 'disabled'}${ac('subirArchivo', { ruta: rutaDe(c.k) + '-kmz' })}>`;

  const botones = puedeEditar() ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
      <button type="button" class="add-row-btn" style="margin:0"${ac('marcarPunto', { k: c.k })}><i class="ti ti-map-pin-plus"></i> Marcar punto</button>
      ${pts.length ? `<button type="button" class="add-row-btn" style="margin:0"${ac('deshacerPunto', { k: c.k })}><i class="ti ti-arrow-back-up"></i> Deshacer</button>
      <button type="button" class="add-row-btn" style="margin:0"${ac('borrarContorno', { k: c.k })}><i class="ti ti-trash"></i> Borrar contorno</button>` : ''}
    </div>` : '';
  const resumen = pts.length
    ? `<b>${pts.length} punto${pts.length > 1 ? 's' : ''} marcado${pts.length > 1 ? 's' : ''}</b>${pts.length >= 3 ? ` · superficie aprox. <b>${areaHa(pts).toFixed(1)} ha</b>` : ' · faltan puntos para cerrar el contorno'}`
    : 'Todavía no hay puntos marcados.';
  const bajar = pts.length >= 3
    ? `<button type="button" class="add-row-btn" style="margin-top:6px"${ac('bajarKml', { k: c.k })}><i class="ti ti-download"></i> Bajar contorno (.kml)</button>` : '';

  return `<div class="hint" style="margin-bottom:6px">Opción 1: subir archivo KMZ/KML</div>${archivo}
    <div class="hint" style="margin:10px 0 0">Opción 2: marcarlo con el GPS. Recorré el perímetro y tocá "Marcar punto" en cada esquina (mínimo 3).</div>
    ${botones}<div class="hint" style="margin-top:6px">${resumen}</div>${bajar}`;
}

// Campos marcados con fila:2 se muestran de a dos por renglón. "ctx" se pasa
// cuando los campos viven dentro de un repetidor.
function agruparEnFilas(campos, data, ctx) {
  let html = '';
  let buffer = [];
  const volcar = () => {
    if (!buffer.length) return;
    html += `<div class="row2">${buffer.join('')}</div>`;
    buffer = [];
  };
  for (const c of campos) {
    const render = renderCampo(c, data, ctx);
    if (c.fila === 2) { buffer.push(render); if (buffer.length === 2) volcar(); }
    else { volcar(); html += render; }
  }
  volcar();
  return html;
}

function panelAvisos(d) {
  const v = (d && d.validacion) || { errores: [], avisos: [] };
  if (!v.errores.length && !v.avisos.length) return '';
  return `<div class="missing-banner" style="margin-bottom:10px">
    ${v.errores.length ? `<strong><i class="ti ti-alert-triangle"></i> Hay que corregir antes de firmar</strong>${v.errores.map((e) => `<div>• ${esc(e.texto)}</div>`).join('')}` : ''}
    ${v.avisos.length ? `<strong style="display:block;margin-top:${v.errores.length ? '8px' : '0'}"><i class="ti ti-info-circle"></i> Advertencias (no impiden firmar)</strong>${v.avisos.map((a) => `<div>${a.destacar ? '⚠ ' : '• '}${esc(a.texto)}</div>`).join('')}` : ''}
  </div>`;
}

// Actualiza en el lugar los campos calculados y los totales, SIN rehacer el
// HTML. Se usa al salir de un campo de texto: si en ese momento se redibujara
// toda la pantalla, el elemento donde el técnico acaba de hacer clic quedaría
// desprendido y se perdería el clic o lo que estaba tipeando.
function refrescarDerivados(raiz, d) {
  const porClave = {};
  MOTOR.recorrerCampos(d, (c) => { porClave[c.k] = c; }, { soloVisibles: false });
  // Los campos de dentro de un repetidor no los recorre recorrerCampos.
  MOTOR.recorrerCampos(d, (c) => {
    if (c.tipo === 'repetidor') (c.campos || []).forEach((sc) => { porClave[c.k + '/' + sc.k] = sc; });
  }, { soloVisibles: false });

  raiz.querySelectorAll('[data-calc]').forEach((el) => {
    const repK = el.dataset.calcRep;
    const campo = repK ? porClave[repK + '/' + el.dataset.calc] : porClave[el.dataset.calc];
    if (!campo) return;
    const item = repK ? (d[repK] || [])[Number(el.dataset.calcI)] : null;
    const v = MOTOR.valorDe(campo, d, item);
    el.value = v ? v + (campo.unidad ? ' ' + campo.unidad : '') : '—';
  });

  raiz.querySelectorAll('[data-sem]').forEach((el) => {
    const repK = el.dataset.semRep;
    const campo = porClave[(repK ? repK + '/' : '') + el.dataset.sem];
    if (campo) el.innerHTML = htmlSemaforo(MOTOR.semaforoDe(campo, d, repK ? (d[repK] || [])[Number(el.dataset.semI)] : null));
  });

  raiz.querySelectorAll('[data-total-fija]').forEach((el) => {
    const campo = porClave[el.dataset.totalFija];
    if (!campo) return;
    const cols = campo.columnas || [];
    const unaCol = cols.length === 1;
    const valores = d[campo.k] || {};
    const suma = (campo.filas || []).reduce((acc, f) => acc + (Number(unaCol ? valores[f] : (valores[f] || {})[cols[0].k]) || 0), 0);
    el.innerHTML = `<b>Total: ${suma.toLocaleString('es-AR')} ${esc(cols[0].unidad || '')}</b>`;
  });

  raiz.querySelectorAll('[data-total-dyn]').forEach((el) => {
    const campo = porClave[el.dataset.totalDyn];
    if (!campo) return;
    const filas = d[campo.k] || [];
    const suma = filas.reduce((acc, f) => acc + (campo.totalProducto
      ? (Number(f[campo.totalProducto[0]]) || 0) * (Number(f[campo.totalProducto[1]]) || 0)
      : (Number(f[campo.totalColumna]) || 0)), 0);
    el.innerHTML = suma ? `<b>${esc(campo.totalEtiqueta || 'Total')}: ${plata(suma)}</b>` : '';
  });
}

// Superficie aproximada del polígono (área esférica simplificada).
function areaHa(pts) {
  if (!pts || pts.length < 3) return 0;
  const R = 6378137;
  const rad = (x) => (x * Math.PI) / 180;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % pts.length];
    a += rad(p2.lng - p1.lng) * (2 + Math.sin(rad(p1.lat)) + Math.sin(rad(p2.lat)));
  }
  return Math.abs((a * R * R) / 2) / 10000;
}

module.exports = {
  escH, esc, ac, despachador, setEditable, puedeEditar, rutaDe, campoDeRuta,
  widgetFoto, aDataUrl, dataUrlABlob, achicarImagen, LADO_FOTO, LADO_DOCUMENTO,
  renderCampo, chip, tablaFija, tablaDinamica, repetidor, grillaIndicadores, widgetArchivo, widgetContorno,
  agruparEnFilas, panelAvisos, areaHa, refrescarDerivados
};
