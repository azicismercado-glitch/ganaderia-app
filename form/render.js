// ============================================================================
// DIBUJO DE LOS CAMPOS — compartido por la app y por el formulario offline.
// ============================================================================
// Las dos pantallas generan el MISMO HTML a partir de la misma definición.
// Lo único que cambia es quién implementa los manejadores (setCampo,
// alternar, subirArchivo, ...): la app los manda al servidor y el offline los
// guarda en el navegador. Por eso acá sólo se arma el HTML.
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

// ------------------------------------------------- dibujar UN campo --------
function renderCampo(c, d) {
  const dis = puedeEditar() ? '' : 'disabled';
  const req = c.firma ? ' <span class="req">*</span>' : '';
  const hint = c.hint ? `<div class="hint">${esc(c.hint)}</div>` : '';
  const label = `<label>${esc(c.label)}${req}${c.unidad && c.tipo === 'numero' ? ` <span class="hint" style="font-weight:400">(${esc(c.unidad)})</span>` : ''}</label>`;
  const v = d[c.k];
  const envolver = (dentro) => `<div class="field-group">${label}${dentro}${hint}</div>`;

  switch (c.tipo) {
    case 'texto':
      return envolver(`<input type="text" value="${esc(v)}" ${dis} placeholder="${esc(c.placeholder || '')}" oninput="setCampo('${c.k}',this.value)">`);
    case 'textoLargo':
      return envolver(`<textarea ${dis} oninput="setCampo('${c.k}',this.value)">${esc(v)}</textarea>`);
    case 'numero':
      return envolver(`<input type="number" step="any" value="${esc(v)}" ${dis} oninput="setCampo('${c.k}',this.value)">`);
    case 'calculado': {
      const calc = MOTOR.valorDe(c, d);
      return envolver(`<input type="text" value="${esc(calc ? calc + (c.unidad ? ' ' + c.unidad : '') : '—')}" disabled>`);
    }
    case 'sino':
      return envolver(`<div class="chip-group">${['Sí', 'No'].map((o) => chip(v, o, c.k)).join('')}</div>`);
    case 'sinoNc':
      return envolver(`<div class="chip-group">${['Sí', 'No', 'No corresponde'].map((o) => chip(v, o, c.k)).join('')}</div>`);
    case 'lista': {
      const sel = `<select ${dis} onchange="setCampoYRedibujar('${c.k}',this.value)">
        <option value="">Elegir…</option>
        ${(c.opciones || []).map((o) => `<option value="${esc(o)}" ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      </select>`;
      const otro = c.otro && /^otr[ao]$/i.test(String(v || ''))
        ? `<input type="text" style="margin-top:6px" placeholder="Detalle" value="${esc(d[c.k + 'OtroDetalle'])}" ${dis} oninput="setCampo('${c.k}OtroDetalle',this.value)">` : '';
      return envolver(sel + otro);
    }
    case 'multi': {
      const arrv = Array.isArray(v) ? v : [];
      const chips = `<div class="chip-group">${(c.opciones || []).map((o) =>
        `<div class="chip ${arrv.includes(o) ? 'selected' : ''} ${puedeEditar() ? '' : 'disabled'}" ${puedeEditar() ? `onclick="alternar('${c.k}','${esc(o)}')"` : ''}>${esc(o)}</div>`).join('')}</div>`;
      const otro = c.otro && arrv.some((x) => /^otr[ao]$/i.test(x))
        ? `<input type="text" style="margin-top:6px" placeholder="Detalle" value="${esc(d[c.k + 'OtroDetalle'])}" ${dis} oninput="setCampo('${c.k}OtroDetalle',this.value)">` : '';
      return envolver(chips + otro);
    }
    case 'tablaFija': return envolver(tablaFija(c, d));
    case 'tablaDinamica': return envolver(tablaDinamica(c, d));
    case 'coordenadas':
      return envolver(`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input type="text" style="flex:1;min-width:180px" value="${esc(v)}" ${dis} placeholder="${esc(c.placeholder || '')}" oninput="setCampo('${c.k}',this.value)">
        ${puedeEditar() ? `<button class="add-row-btn" style="margin:0" type="button" onclick="usarMiUbicacion('${c.k}')"><i class="ti ti-current-location"></i> Usar mi ubicación</button>` : ''}
      </div>`);
    case 'contorno': return envolver(widgetContorno(c, d));
    case 'archivo': return envolver(widgetArchivo(c, d));
    case 'nota': return `<div class="hint" style="margin:6px 0">${esc(c.label)}</div>`;
    default:
      return envolver(`<input type="text" value="${esc(v)}" ${dis} oninput="setCampo('${c.k}',this.value)">`);
  }
}

// chip(valorActual, valor, clave) — el orden importa: invertir valor y
// etiqueta hacía que una opción nunca se reconociera como elegida.
function chip(actual, valor, clave) {
  const sel = actual === valor;
  const ed = puedeEditar();
  return `<div class="chip ${sel ? 'selected' : ''} ${ed ? '' : 'disabled'}" ${ed ? `onclick="setChip('${clave}','${esc(valor)}')"` : ''}>${esc(valor)}</div>`;
}

function tablaFija(c, d) {
  const dis = puedeEditar() ? '' : 'disabled';
  const cols = c.columnas || [];
  const valores = d[c.k] || {};
  const unaCol = cols.length === 1;
  const filas = (c.filas || []).map((f) => {
    const celdas = cols.map((col) => {
      const val = unaCol ? valores[f] : (valores[f] || {})[col.k];
      return `<td><input type="${col.tipo === 'numero' ? 'number' : 'text'}" step="any" value="${esc(val)}" ${dis}
        oninput="setTablaFija('${c.k}','${esc(f)}','${esc(col.k)}',this.value,${unaCol})"></td>`;
    }).join('');
    return `<tr><td style="white-space:nowrap">${esc(f)}</td>${celdas}</tr>`;
  }).join('');
  let total = '';
  if (c.totalizar) {
    const suma = (c.filas || []).reduce((s, f) => s + (Number(unaCol ? valores[f] : (valores[f] || {})[cols[0].k]) || 0), 0);
    total = `<div class="hint" style="margin-top:4px"><b>Total: ${suma.toLocaleString('es-AR')} ${esc(cols[0].unidad || '')}</b></div>`;
  }
  return `<div class="table-scroll"><table><thead><tr><th></th>${cols.map((col) => `<th>${esc(col.label)}</th>`).join('')}</tr></thead>
    <tbody>${filas}</tbody></table></div>${total}`;
}

function tablaDinamica(c, d) {
  const dis = puedeEditar() ? '' : 'disabled';
  const cols = c.columnas || [];
  const filas = (d[c.k] || []);
  const cuerpo = filas.map((f, i) => {
    const celdas = cols.map((col) => {
      if (col.tipo === 'lista') {
        return `<td><select ${dis} onchange="setFila('${c.k}',${i},'${esc(col.k)}',this.value)">
          <option value="">Elegir…</option>
          ${(col.opciones || []).map((o) => `<option value="${esc(o)}" ${f[col.k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
        </select></td>`;
      }
      return `<td><input type="${col.tipo === 'numero' ? 'number' : 'text'}" step="any" value="${esc(f[col.k])}" ${dis}
        oninput="setFila('${c.k}',${i},'${esc(col.k)}',this.value)"></td>`;
    }).join('');
    const quitar = puedeEditar() ? `<td><button class="row-remove" type="button" onclick="quitarFila('${c.k}',${i})"><i class="ti ti-trash"></i></button></td>` : '';
    return `<tr>${celdas}${quitar}</tr>`;
  }).join('');
  const agregar = puedeEditar()
    ? `<button class="add-row-btn" type="button" onclick="agregarFila('${c.k}')"><i class="ti ti-plus"></i> Agregar ${esc(c.etiquetaFila || 'fila')}</button>` : '';
  return `<div class="table-scroll"><table><thead><tr>${cols.map((col) => `<th>${esc(col.label)}</th>`).join('')}${puedeEditar() ? '<th></th>' : ''}</tr></thead>
    <tbody>${cuerpo || `<tr><td colspan="${cols.length + 1}" class="hint">Sin filas cargadas.</td></tr>`}</tbody></table></div>${agregar}`;
}

function widgetArchivo(c, d) {
  const a = d[c.k];
  if (a && a.url) {
    return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <a href="${esc(a.url)}" target="_blank" rel="noopener"><i class="ti ti-paperclip"></i> ${esc(a.originalName || 'Ver archivo')}</a>
      ${puedeEditar() ? `<button class="add-row-btn" style="margin:0" type="button" onclick="quitarArchivo('${rutaDe(c.k)}')">Quitar</button>` : ''}
    </div>`;
  }
  const acepta = c.acepta === 'kmz' ? '.kmz,.kml' : 'image/*,application/pdf';
  return `<input type="file" accept="${acepta}" ${puedeEditar() ? '' : 'disabled'} onchange="subirArchivo('${rutaDe(c.k)}',this)">`;
}

function widgetContorno(c, d) {
  const val = d[c.k] || { archivo: null, puntos: [] };
  const pts = val.puntos || [];
  const archivo = val.archivo
    ? `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <a href="${esc(val.archivo.url)}" target="_blank" rel="noopener"><i class="ti ti-map-pin"></i> ${esc(val.archivo.originalName || 'Ver archivo')}</a>
        ${puedeEditar() ? `<button class="add-row-btn" style="margin:0" type="button" onclick="quitarArchivo('${rutaDe(c.k)}-kmz')">Quitar</button>` : ''}
      </div>`
    : `<input type="file" accept=".kmz,.kml" ${puedeEditar() ? '' : 'disabled'} onchange="subirArchivo('${rutaDe(c.k)}-kmz',this)">`;

  const botones = puedeEditar() ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
      <button class="add-row-btn" style="margin:0" type="button" onclick="marcarPunto('${c.k}')"><i class="ti ti-map-pin-plus"></i> Marcar punto</button>
      ${pts.length ? `<button class="add-row-btn" style="margin:0" type="button" onclick="deshacerPunto('${c.k}')"><i class="ti ti-arrow-back-up"></i> Deshacer</button>
      <button class="add-row-btn" style="margin:0" type="button" onclick="borrarContorno('${c.k}')"><i class="ti ti-trash"></i> Borrar contorno</button>` : ''}
    </div>` : '';
  const resumen = pts.length
    ? `<b>${pts.length} punto${pts.length > 1 ? 's' : ''} marcado${pts.length > 1 ? 's' : ''}</b>${pts.length >= 3 ? ` · superficie aprox. <b>${areaHa(pts).toFixed(1)} ha</b>` : ' · faltan puntos para cerrar el contorno'}`
    : 'Todavía no hay puntos marcados.';
  const bajar = pts.length >= 3 ? `<button class="add-row-btn" style="margin-top:6px" type="button" onclick="bajarKml('${c.k}')"><i class="ti ti-download"></i> Bajar contorno (.kml)</button>` : '';
  return `<div class="hint" style="margin-bottom:6px">Opción 1: subir archivo KMZ/KML</div>${archivo}
    <div class="hint" style="margin:10px 0 0">Opción 2: marcarlo con el GPS. Recorré el perímetro y tocá "Marcar punto" en cada esquina (mínimo 3).</div>
    ${botones}<div class="hint" style="margin-top:6px">${resumen}</div>${bajar}`;
}



function agruparEnFilas(campos, data) {
  let html = '';
  let buffer = [];
  const volcar = () => {
    if (!buffer.length) return;
    html += `<div class="row2">${buffer.join('')}</div>`;
    buffer = [];
  };
  for (const c of campos) {
    const render = renderCampo(c, data);
    if (c.fila === 2) { buffer.push(render); if (buffer.length === 2) volcar(); }
    else { volcar(); html += render; }
  }
  volcar();
  return html;
}
function panelAvisos(d) {
  const v = d.validacion || { errores: [], avisos: [] };
  if (!v.errores.length && !v.avisos.length) return '';
  const linea = (t, clase) => `<div class="${clase}">${esc(t)}</div>`;
  return `<div class="missing-banner" style="margin-bottom:10px">
    ${v.errores.length ? `<strong><i class="ti ti-alert-triangle"></i> Hay que corregir antes de firmar</strong>${v.errores.map((e) => linea('• ' + e.texto, '')).join('')}` : ''}
    ${v.avisos.length ? `<strong style="display:block;margin-top:${v.errores.length ? '8px' : '0'}"><i class="ti ti-info-circle"></i> Advertencias (no impiden firmar)</strong>${v.avisos.map((a) => linea((a.destacar ? '⚠ ' : '• ') + a.texto, '')).join('')}` : ''}
  </div>`;
}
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
  escH, esc, setEditable, puedeEditar, rutaDe,
  renderCampo, chip, tablaFija, tablaDinamica, widgetArchivo, widgetContorno,
  agruparEnFilas, panelAvisos, areaHa
};
