// PDF del diagnóstico. NO tiene la lista de campos escrita a mano: recorre la
// definición del formulario (/form/definicion.js) y arma una sección por
// solapa. Un campo nuevo en la definición aparece solo en el PDF.
const PDFDocument = require('pdfkit');
const zlib = require('zlib');
const { SIGNATURE_LABELS, STAGE_LABELS } = require('./constants');
const { SOLAPAS } = require('../form/definicion');
const motor = require('../form/motor');
const { bajarImagen, esFotoDeSitio } = require('./cloudinary');

const BLUE = '#1C2443';
const ROJO = '#9B1C1C';
const has = motor.has;
const arr = (v) => (Array.isArray(v) ? v : []);
const fmtDate = (ts) => (ts ? new Date(ts).toLocaleString('es-AR') : '—');

// pdfkit decodifica el PNG de forma asíncrona por dentro (vía zlib), y si el
// archivo viene corrupto tira una excepción que NO se puede atrapar con un
// try/catch alrededor de doc.image(): tumbaría el proceso. Por eso se valida
// el PNG a mano antes de pasárselo.
function pngDecodeOk(buf) {
  try {
    if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return false;
    let offset = 8;
    const idat = [];
    while (offset + 8 <= buf.length) {
      const len = buf.readUInt32BE(offset);
      const type = buf.toString('ascii', offset + 4, offset + 8);
      const dataStart = offset + 8;
      if (dataStart + len > buf.length) return false;
      if (type === 'IDAT') idat.push(buf.slice(dataStart, dataStart + len));
      if (type === 'IEND') break;
      offset = dataStart + len + 4;
    }
    if (!idat.length) return false;
    zlib.inflateSync(Buffer.concat(idat));
    return true;
  } catch (e) { return false; }
}

// Baja de Cloudinary las fotos de los sitios y de las visitas, antes de armar
// el PDF. Devuelve un mapa nombre de archivo -> imagen (o null si no se pudo).
async function traerFotos(diagId, data, visitas) {
  const nombres = motor.fotosDeItems(data).map((x) => x.foto.filename);
  arr(visitas).forEach((v) => arr(v.sitios).forEach((s) => Object.values(s.fotos || {}).forEach((f) => nombres.push(f.filename))));
  const pendientes = [...new Set(nombres)].filter((f) => esFotoDeSitio(diagId, f));
  const mapa = {};
  const tope = AbortSignal.timeout(15000); // para todas juntas
  while (pendientes.length) {
    await Promise.all(pendientes.splice(0, 8).map(async (f) => { mapa[f] = await bajarImagen(f, tope); }));
  }
  return mapa;
}

async function generarDiagnosticoPDF(datos) {
  return armarPDF({ ...datos, fotos: await traerFotos(datos.id, datos.data, datos.visitas) });
}
function armarPDF({ data, docStatus, signatures, visitas, validacion, fotos }) {
  const d = motor.normalizar(data || {});
  const sigs = signatures || {};
  const val = validacion || { avisos: [], errores: [] };

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 44, size: 'A4', bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let n = 0;
    // Con franjas y bloques dibujados a mano hay que medir ANTES de escribir y
    // pasar de página a mano; si no, pdfkit pagina solo y superpone el texto.
    const checkSpace = (h) => {
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
    };

    // ---------------- encabezado ----------------
    doc.fontSize(16).fillColor(BLUE).font('Helvetica-Bold').text('Diagnóstico de Ganadería Sostenible');
    doc.fontSize(9).fillColor('#555').font('Helvetica').text('Bovinos de carne — Consejo Federal de Inversiones (CFI)');
    doc.text(`Estado: ${STAGE_LABELS[docStatus] || docStatus || '—'}  ·  Generado: ${fmtDate(new Date())}`);
    doc.moveDown(0.4);
    doc.strokeColor(BLUE).lineWidth(1.3)
      .moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.5);

    // ---------------- motor de secciones ----------------
    // Se arma la sección en una lista de líneas ANTES de escribir, para saber
    // si quedó contenido y no imprimir el título de una sección vacía.
    function section(titulo, armar) {
      const lines = [];
      const api = {
        kv(label, value, unidad) { if (has(value)) lines.push({ t: 'kv', label, value: String(value), unidad }); },
        kvText(label, value) { if (has(value)) lines.push({ t: 'text', label, value: String(value) }); },
        rows(headers, items) { if (arr(items).length) lines.push({ t: 'rows', headers, items }); },
        raw(texto) { if (has(texto)) lines.push({ t: 'raw', value: String(texto) }); },
        sub(s) { lines.push({ t: 'sub', value: s }); },
        // [{ titulo, foto }] — de a dos por renglón.
        fotos(lista) { if (lista.length) lines.push({ t: 'fotos', lista }); },
        alerta(texto) { if (has(texto)) lines.push({ t: 'alerta', value: String(texto) }); }
      };
      armar(api);
      if (!lines.some((l) => l.t !== 'sub')) return;

      n++;
      // El título de sección nunca debe quedar solo al pie de página.
      checkSpace(42);
      doc.moveDown(0.45);
      doc.fontSize(11.5).fillColor(BLUE).font('Helvetica-Bold').text(`${n}. ${titulo}`);
      doc.moveDown(0.15);
      doc.fillColor('#111');

      let subPendiente = null;
      for (const l of lines) {
        if (l.t === 'sub') { subPendiente = l.value; continue; }
        if (subPendiente) {
          checkSpace(16);
          doc.fontSize(9.5).font('Helvetica-BoldOblique').fillColor('#111').text(subPendiente);
          doc.moveDown(0.1);
          subPendiente = null;
        }
        if (l.t === 'fotos') {
          const izq = doc.page.margins.left, ancho = 232, alto = 174;
          for (let i = 0; i < l.lista.length; i += 2) {
            checkSpace(alto + 26);
            const y = doc.y;
            l.lista.slice(i, i + 2).forEach(({ titulo, foto }, col) => {
              const x = izq + col * (ancho + 14);
              const cuando = foto.fecha ? ` — ${fmtDate(foto.fecha).split(',')[0]}` : '';
              doc.fontSize(8).font('Helvetica-Bold').fillColor('#111').text(titulo + cuando, x, y, { width: ancho, height: 10, ellipsis: true });
              try {
                if (!fotos[foto.filename]) throw new Error('sin imagen');
                doc.image(fotos[foto.filename], x, y + 12, { fit: [ancho, alto] });
              } catch (e) {
                doc.fontSize(8).font('Helvetica').fillColor('#666').text('No se pudo incluir la foto. Está disponible en la app.', x, y + 14, { width: ancho });
              }
            });
            doc.fillColor('#111');
            doc.x = izq; doc.y = y + alto + 20;
          }
          continue;
        }
        if (l.t === 'kv') {
          const texto = `${l.value}${l.unidad ? ' ' + l.unidad : ''}`;
          checkSpace(13);
          // Nunca text(..., {continued:true}) seguido de text(''): deja la
          // línea colgada y lo siguiente se escribe encima.
          doc.fontSize(9).font('Helvetica-Bold').text(`${l.label}: `, { continued: true });
          doc.font('Helvetica').text(texto);
        } else if (l.t === 'text') {
          const alto = doc.fontSize(9).font('Helvetica').heightOfString(l.value) + 16;
          checkSpace(alto);
          doc.fontSize(9).font('Helvetica-Bold').text(`${l.label}:`);
          doc.font('Helvetica').text(l.value);
          doc.moveDown(0.1);
        } else if (l.t === 'raw') {
          const alto = doc.fontSize(9).font('Helvetica').heightOfString(l.value) + 4;
          checkSpace(Math.min(alto, 200));
          doc.fontSize(9).font('Helvetica').text(l.value);
        } else if (l.t === 'alerta') {
          const alto = doc.fontSize(9).font('Helvetica-Bold').heightOfString(l.value) + 10;
          checkSpace(alto);
          doc.fontSize(9).font('Helvetica-Bold').fillColor(ROJO).text(`! ${l.value}`);
          doc.fillColor('#111');
        } else if (l.t === 'rows') {
          checkSpace(16);
          doc.fontSize(8.5).font('Helvetica-Bold').text(l.headers.join('  ·  '));
          doc.font('Helvetica');
          l.items.forEach((row) => {
            checkSpace(12);
            const linea = l.headers.map((h, i) => (has(row[i]) ? `${h}: ${row[i]}` : null)).filter(Boolean).join('   ·   ');
            doc.fontSize(8.5).text(`– ${linea}`);
          });
          doc.moveDown(0.15);
        }
      }
      doc.moveDown(0.2);
    }

    // ---------------- avisos destacados ----------------
    const destacados = arr(val.avisos).filter((a) => a.destacar);
    if (destacados.length) {
      checkSpace(30 + destacados.length * 14);
      doc.fontSize(10).fillColor(ROJO).font('Helvetica-Bold').text('ATENCIÓN');
      destacados.forEach((a) => doc.fontSize(9).font('Helvetica-Bold').text(`! ${a.texto}`));
      doc.fillColor('#111').moveDown(0.4);
    }

    // ---------------- una sección por solapa, desde la definición ----------
    for (const solapa of motor.solapasVisibles(d)) {
      if (solapa.especial || solapa.pendiente) continue;
      section(solapa.titulo, (s) => {
        for (const grupo of solapa.grupos || []) {
          if (!motor.visible(grupo, d)) continue;
          let tituloGrupo = grupo.titulo;
          for (const campo of grupo.campos || []) {
            if (!motor.visible(campo, d) || campo.tipo === 'nota') continue;
            const valor = motor.valorDe(campo, d);
            if (!has(valor)) continue;
            if (tituloGrupo) { s.sub(tituloGrupo); tituloGrupo = null; }

            // Los indicadores tienen su propia sección más abajo.
            if (campo.tipo === 'indicadores') continue;
            if (campo.tipo === 'repetidor') {
              // Un bloque por ítem (p. ej. cada sitio de observación), con
              // sus propios campos. Sale de la misma definición.
              arr(valor).forEach((it, idx) => {
                const nombre = it[campo.campoTitulo || 'nombre'] || `${campo.etiquetaItem || 'Ítem'} ${idx + 1}`;
                s.sub(`${campo.label} — ${nombre}`);
                for (const sub of campo.campos || []) {
                  if (sub.tipo === 'nota' || sub.tipo === 'foto') continue;
                  if (typeof sub.cuando === 'function' && !sub.cuando(d, it)) continue;
                  const sv = sub.tipo === 'calculado' ? motor.valorDe(sub, d, it) : it[sub.k];
                  if (!has(sv)) continue;
                  const texto = Array.isArray(sv) ? sv.join(', ') : String(sv);
                  s.kv(sub.label, texto, (sub.tipo === 'numero' ? sub.unidad || '' : '') + motor.marcaSemaforo(sub, d, it));
                }
                s.fotos((campo.campos || []).filter((sc) => sc.tipo === 'foto' && it[sc.k]).map((sc) => ({ titulo: sc.label, foto: it[sc.k] })));
              });
            } else if (campo.tipo === 'tablaDinamica') {
              const cols = campo.columnas || [];
              s.rows(cols.map((c) => c.label), arr(valor).filter((f) => has(f)).map((f) => cols.map((c) => f[c.k])));
            } else if (campo.tipo === 'tablaFija') {
              const cols = campo.columnas || [];
              const unaCol = cols.length === 1;
              const filas = (campo.filas || []).filter((f) => has(valor[f]));
              const dato = (f) => (unaCol ? valor[f] : (valor[f] || {}));
              // Con una sola columna se lista "fila: valor unidad" en vez de
              // repetir la etiqueta del campo en cada renglón.
              if (unaCol) {
                s.sub(campo.label);
                filas.forEach((f) => s.kv(motor.etiquetaFila(campo, f), dato(f), cols[0].unidad || cols[0].label.toLowerCase()));
              } else {
                s.rows(['Detalle', ...cols.map((c) => c.label)], filas.map((f) => [motor.etiquetaFila(campo, f), ...cols.map((c) => dato(f)[c.k])]));
              }
              if (campo.totalizar) {
                const total = filas.reduce((acc, f) => acc + (Number(unaCol ? dato(f) : dato(f)[cols[0].k]) || 0), 0);
                if (total) s.kv('Total', total, (cols[0].unidad || cols[0].label).toLowerCase());
              }
            } else if (campo.tipo === 'textoLargo') {
              s.kvText(campo.label, valor);
            } else {
              s.kv(campo.label, motor.textoDe(campo, d), (campo.tipo === 'calculado' || campo.tipo === 'numero' ? campo.unidad || '' : '') + motor.marcaSemaforo(campo, d));
            }
          }
        }
      });
    }

    // ---------------- indicadores de impacto ----------------
    const inds = arr(d.indicadores).filter((i) => has(i.actual) || has(i.proyectada));
    if (inds.length) {
      section('Indicadores de impacto', (s) => {
        s.rows(['Indicador', 'Unidad', 'Actual', 'Proyectada', 'Observaciones'],
          inds.map((i) => [i.indicador, i.unidad, i.actual, i.proyectada, i.obs]));
      });
    }

    // ---------------- visitas de seguimiento ----------------
    if (arr(visitas).length) {
      section('Registro de visitas de seguimiento', (s) => {
        arr(visitas).forEach((v, i) => {
          s.sub(`Visita ${i + 1} — ${String(v.fecha).split('-').reverse().join('/')}`);
          s.kv('Avance de obra', v.avanceObra != null ? v.avanceObra + '%' : '');
          s.rows(['Indicador', 'Proyectada', 'Valor real', 'Resultado'],
            arr(v.indicadores).map((x) => [
              x.indicador,
              x.proyectada ? x.proyectada + (x.unidad ? ' ' + x.unidad : '') : '',
              x.valor + (x.unidad ? ' ' + x.unidad : ''),
              x.logrado
            ]));
          s.kv('Observaciones', v.observaciones);
          s.kv('Cargada por', v.usuario);
          arr(v.sitios).forEach((x) => s.fotos(Object.entries(x.fotos || {}).map(([k, foto]) => ({
            titulo: `${x.nombre}: ${k === 'fotoSuelo' ? 'suelo de cerca' : 'panorámica'}`, foto }))));
        });
      });
    }

    // ---------------- observaciones del análisis ----------------
    const avisos = arr(val.avisos);
    if (avisos.length) {
      section('Observaciones del análisis técnico', (s) => {
        avisos.forEach((a) => (a.destacar ? s.alerta(a.texto) : s.raw('- ' + a.texto)));
      });
    }

    if (sigs.cfi && sigs.cfi.informe) {
      section('Conformidad Técnica (CFI)', (s) => s.raw(sigs.cfi.informe));
    }

    // ---------------- firmas ----------------
    n++;
    checkSpace(46);
    doc.moveDown(0.45);
    doc.fontSize(11.5).fillColor(BLUE).font('Helvetica-Bold').text(`${n}. Firmas`);
    doc.moveDown(0.2);
    doc.fillColor('#111');
    for (const rol of ['tecnico', 'provincia', 'cfi']) {
      const s = sigs[rol];
      checkSpace(60);
      doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#111').text(SIGNATURE_LABELS[rol]);
      doc.fontSize(8.5).font('Helvetica');
      if (!s) { doc.text('Pendiente'); doc.moveDown(0.4); continue; }
      doc.text(`Firmado — usuario ${s.usuario}  ·  ${fmtDate(s.timestamp)}`);
      if (s.geo) doc.text(`Ubicación declarada: ${s.geo}`);
      if (s.conObservaciones && s.observaciones) doc.text(`Observaciones: ${s.observaciones}`);
      doc.fontSize(7).fillColor('#666').text(`Huella SHA-256 del contenido: ${s.hash || '—'}`);
      doc.fillColor('#111');
      if (s.image) {
        try {
          const buf = Buffer.from(String(s.image).replace(/^data:image\/\w+;base64,/, ''), 'base64');
          if (pngDecodeOk(buf)) {
            checkSpace(70);
            const y = doc.y;
            doc.image(buf, doc.x, y, { width: 160, height: 60, fit: [160, 60] });
            // doc.image() no mueve el cursor solo: hay que avanzarlo a mano o
            // el texto siguiente queda encimado.
            doc.y = y + 64;
            doc.x = doc.page.margins.left;
          }
        } catch (e) { /* firma corrupta: se omite sin romper el PDF */ }
      }
      doc.moveDown(0.4);
    }

    doc.moveDown(0.3);
    doc.fontSize(7.5).fillColor('#666').text(
      'Documento generado automáticamente por la aplicación de Diagnóstico de Ganadería Sostenible del CFI. ' +
      'Las firmas electrónicas registran usuario autenticado, reautenticación al momento de firmar, ' +
      'fecha y hora del servidor, ubicación declarada y huella SHA-256 del contenido firmado.'
    );

    doc.end();
  });
}

module.exports = { generarDiagnosticoPDF, pngDecodeOk };
