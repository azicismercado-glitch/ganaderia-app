// ============================================================================
// DEFINICIÓN DEL FORMULARIO — un solo lugar.
// ============================================================================
// De este archivo se generan: la pantalla de la app, el formulario sin
// conexión, el PDF, la impresión, la planilla Excel y la validación para
// firmar. Agregar o cambiar un campo es tocar SOLO este archivo.
//
// Cada campo tiene:
//   k        clave con la que se guarda en la base (diagnosticos.data)
//   label    lo que lee el técnico en pantalla
//   tipo     texto | textoLargo | numero | lista | multi | sino | sinoNc |
//            coordenadas | contorno | archivo | tablaFija | tablaDinamica |
//            calculado | repetidor | nota
//   firma    true  = obligatorio para poder firmar (lo controla la validación)
//   cuando   (d) => bool : si falta, el campo se muestra siempre
//   unidad   se muestra al lado del número y sale en el PDF
//   hint     aclaración chica debajo del campo
//   otro     true = si se elige/marca "Otro", aparece solo un campo de detalle
// ============================================================================

const P = require('./parametros');

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const CATEGORIAS_RODEO = ['Vacas', 'Vaquillonas', 'Toros', 'Terneros/as', 'Novillitos', 'Novillos', 'Vacas de refugo'];
const TIPOS_VEGETACION = [
  'Pastizal natural', 'Monte nativo con ganado', 'Monte nativo sin ganado (reserva)',
  'Pasturas implantadas', 'Verdeos', 'Agricultura', 'Improductivo'
];

const n = (v) => (String(v ?? '').trim() === '' ? 0 : Number(v) || 0);
// "Hace cría" habilita las preguntas de servicio, preñez y destete.
const haceCria = (d) => (d.actividad || []).some((a) => a === 'Cría' || a === 'Ciclo completo');
const pastoreoRotativo = (d) => ['Rotativo', 'Rotativo intensivo (PRV)', 'Pastoreo planificado / manejo holístico'].includes(d.sistemaPastoreo);
const tieneFuenteNatural = (d) => (d.fuentesAgua || []).some((f) => ['Río o arroyo', 'Laguna'].includes(f));

// --- Cálculos derivados ----------------------------------------------------
function evTotales(d) {
  const filas = d.existencias || {};
  let total = 0;
  for (const cat of CATEGORIAS_RODEO) total += n(filas[cat]) * (P.EQUIVALENCIAS_EV[cat] || 0);
  return total ? total.toFixed(1) : '';
}
function cargaAnimal(d) {
  const ev = Number(evTotales(d)) || 0;
  const ha = n(d.superficieGanadera);
  return ev && ha ? (ev / ha).toFixed(2) : '';
}
function cabezasTotales(d) {
  const filas = d.existencias || {};
  return CATEGORIAS_RODEO.reduce((s, c) => s + n(filas[c]), 0);
}

// ============================================================================
// SOLAPAS
// ============================================================================
const SOLAPAS = [

  // ---------------------------------------------------------------- 1 -------
  {
    id: 'estab', titulo: 'Establecimiento', tituloCorto: 'Establec.', icono: 'ti-id',
    grupos: [
      {
        titulo: 'Datos del productor y el establecimiento',
        campos: [
          { k: 'productor', label: 'Productor (nombre y apellido o razón social)', tipo: 'texto', firma: true },
          { k: 'establecimiento', label: 'Nombre del establecimiento', tipo: 'texto', firma: true },
          { k: 'renspa', label: 'RENSPA', tipo: 'texto', firma: true, fila: 2 },
          { k: 'cuit', label: 'CUIT', tipo: 'texto', placeholder: '30-XXXXXXXX-X', fila: 2,
            hint: 'Para cruzar este diagnóstico con el crédito en SIGI.' },
          { k: 'provincia', label: 'Provincia', tipo: 'lista', opciones: P.PROVINCIAS, firma: true, fila: 2 },
          { k: 'deptoLocalidad', label: 'Departamento / localidad', tipo: 'texto', firma: true, fila: 2 },
          { k: 'tenencia', label: 'Tenencia de la tierra', tipo: 'lista',
            opciones: ['Propia', 'Arrendada', 'Mixta', 'Comodato', 'Ocupación con derechos posesorios'] }
        ]
      },
      {
        titulo: 'Ubicación',
        campos: [
          { k: 'coordenadas', label: 'Coordenadas', tipo: 'coordenadas', placeholder: 'Ej: -31.4201, -64.1888' },
          { k: 'contorno', label: 'Contorno del establecimiento', tipo: 'contorno' }
        ]
      },
      {
        titulo: 'Ambiente',
        campos: [
          { k: 'ecorregion', label: 'Ecorregión', tipo: 'lista', opciones: P.ECORREGIONES, firma: true, fila: 2 },
          { k: 'precipitacion', label: 'Precipitación media anual', tipo: 'numero', unidad: 'mm', fila: 2 }
        ]
      },
      {
        titulo: 'Superficies',
        campos: [
          { k: 'superficieTotal', label: 'Superficie total', tipo: 'numero', unidad: 'ha', firma: true, fila: 2 },
          { k: 'superficieGanadera', label: 'Superficie ganadera', tipo: 'numero', unidad: 'ha', firma: true, fila: 2,
            hint: 'No puede ser mayor que la superficie total.' },
          { k: 'superficieVegetacion', label: 'Superficie por tipo de vegetación', tipo: 'tablaFija',
            filas: TIPOS_VEGETACION, columnas: [{ k: 'ha', label: 'Hectáreas', tipo: 'numero', unidad: 'ha' }],
            totalizar: true, hint: 'La suma no puede superar la superficie total.' }
        ]
      },
      {
        titulo: 'Alcance del diagnóstico',
        campos: [
          { k: 'monteNativo', label: '¿Tiene monte nativo?', tipo: 'sino', firma: true,
            hint: 'Si la respuesta es Sí, se habilita la solapa "Monte nativo y biodiversidad".' },
          { k: 'regenerativo', label: '¿El establecimiento aplica o busca manejo regenerativo / certificación EOV?', tipo: 'sino',
            hint: 'Si la respuesta es Sí, la solapa "Suelo y vegetación" pide además los indicadores del protocolo EOV.' },
          { k: 'obsEstablecimiento', label: 'Observaciones', tipo: 'textoLargo' }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 2 -------
  {
    id: 'rodeo', titulo: 'Rodeo y sistema productivo', tituloCorto: 'Rodeo', icono: 'ti-cow',
    grupos: [
      {
        titulo: 'Actividad y existencias',
        campos: [
          { k: 'actividad', label: 'Actividad', tipo: 'multi', firma: true,
            opciones: ['Cría', 'Recría', 'Invernada / engorde a pasto', 'Terminación a corral', 'Ciclo completo'] },
          { k: 'existencias', label: 'Existencias por categoría', tipo: 'tablaFija', firma: true,
            filas: CATEGORIAS_RODEO, columnas: [{ k: 'cabezas', label: 'Cabezas', tipo: 'numero', unidad: 'cabezas' }], totalizar: true,
            hint: 'Hay que cargar al menos una categoría.' },
          { k: 'raza', label: 'Raza / biotipo predominante', tipo: 'texto' },
          { k: 'evTotales', label: 'Equivalentes vaca totales', tipo: 'calculado', calc: evTotales, unidad: 'EV', fila: 2,
            hint: 'Calculado con la tabla de equivalencias (a confirmar por el área técnica).' },
          { k: 'cargaAnimal', label: 'Carga animal', tipo: 'calculado', calc: cargaAnimal, unidad: 'EV/ha ganadera', fila: 2 }
        ]
      },
      {
        titulo: 'Manejo reproductivo',
        cuando: haceCria,
        campos: [
          { k: 'servicio', label: 'Servicio', tipo: 'lista', opciones: ['Estacionado', 'Continuo'] },
          { k: 'mesesServicio', label: 'Meses de servicio', tipo: 'multi', opciones: MESES,
            cuando: (d) => d.servicio === 'Estacionado' },
          { k: 'diagnosticoPrenez', label: 'Diagnóstico de preñez', tipo: 'lista',
            opciones: ['Tacto', 'Ecografía', 'No se hace'] },
          { k: 'pctPrenez', label: '% de preñez del último año', tipo: 'numero', unidad: '%', fila: 2,
            cuando: (d) => d.diagnosticoPrenez === 'Tacto' || d.diagnosticoPrenez === 'Ecografía' },
          { k: 'pctDestete', label: '% de destete del último año', tipo: 'numero', unidad: '%', fila: 2 },
          { k: 'tipoDestete', label: 'Tipo de destete', tipo: 'multi',
            opciones: ['Tradicional (6-8 meses)', 'Anticipado', 'Precoz'] },
          { k: 'pesoDestete', label: 'Peso promedio al destete', tipo: 'numero', unidad: 'kg' }
        ]
      },
      {
        titulo: 'Resultados y comercialización',
        campos: [
          { k: 'pctMortandad', label: '% de mortandad anual', tipo: 'numero', unidad: '%', fila: 2 },
          { k: 'produccionCarne', label: 'Producción de carne', tipo: 'numero', unidad: 'kg/ha/año', fila: 2,
            hint: 'Si no se conoce, dejalo vacío.' },
          { k: 'destinoVenta', label: 'Destino de la venta', tipo: 'multi',
            opciones: ['Invernada', 'Faena', 'Feedlot', 'Exportación', 'Consumo propio'] },
          { k: 'registrosProductivos', label: '¿Lleva registros productivos?', tipo: 'sino',
            hint: 'Libretas, software, balanza.' }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 3 -------
  {
    id: 'forrajes', titulo: 'Forrajes y manejo del pastoreo', tituloCorto: 'Forrajes', icono: 'ti-plant-2',
    grupos: [
      {
        titulo: 'Recursos forrajeros',
        campos: [
          { k: 'recursosForrajeros', label: 'Recursos forrajeros', tipo: 'tablaDinamica', firma: true,
            etiquetaFila: 'recurso', columnas: [
              { k: 'recurso', label: 'Recurso', tipo: 'lista', opciones: [
                'Pastizal natural', 'Monte con pastoreo', 'Pastura megatérmica — Gatton panic',
                'Pastura megatérmica — Buffel', 'Pastura megatérmica — Grama rhodes',
                'Pastura megatérmica — Otra', 'Alfalfa', 'Verdeo de invierno', 'Verdeo de verano', 'Banco forrajero'] },
              { k: 'superficie', label: 'Sup. (ha)', tipo: 'numero' },
              { k: 'estado', label: 'Estado', tipo: 'lista', opciones: ['Bueno', 'Regular', 'Malo'] }
            ],
            hint: 'Hay que cargar al menos un recurso.' }
        ]
      },
      {
        titulo: 'Manejo del pastoreo',
        campos: [
          { k: 'sistemaPastoreo', label: 'Sistema de pastoreo', tipo: 'lista', firma: true,
            opciones: ['Continuo', 'Rotativo', 'Rotativo intensivo (PRV)', 'Pastoreo planificado / manejo holístico', 'Diferido'] },
          { k: 'cantidadPotreros', label: 'Cantidad de potreros o parcelas', tipo: 'numero', unidad: 'n°', fila: 2 },
          { k: 'diasOcupacion', label: 'Días de ocupación promedio', tipo: 'numero', unidad: 'días', fila: 2, cuando: pastoreoRotativo },
          { k: 'diasDescanso', label: 'Días de descanso promedio', tipo: 'numero', unidad: 'días', fila: 2, cuando: pastoreoRotativo },
          { k: 'ajusteCarga', label: '¿Cómo ajusta la carga?', tipo: 'lista', otro: true,
            opciones: ['Según disponibilidad de forraje medida', 'A ojo', 'Carga fija todo el año', 'Otra'] },
          { k: 'planificacionEscrita', label: '¿Tiene planificación de pastoreo escrita?', tipo: 'sino' }
        ]
      },
      {
        titulo: 'Reservas y suplementación',
        campos: [
          { k: 'reservasForrajeras', label: 'Reservas forrajeras para la época seca', tipo: 'multi',
            opciones: ['Rollos', 'Silo', 'Diferido en pie', 'Ninguna'] },
          { k: 'suplementacion', label: '¿Suplementa?', tipo: 'sino' },
          { k: 'tipoSuplemento', label: 'Tipo de suplemento', tipo: 'multi', otro: true,
            opciones: ['Proteico', 'Energético', 'Mineral', 'Otro'], cuando: (d) => d.suplementacion === 'Sí' }
        ]
      },
      {
        titulo: 'Intervenciones sobre la vegetación',
        campos: [
          { k: 'usoFuego', label: 'Uso del fuego', tipo: 'lista',
            opciones: ['No usa', 'Quema prescripta autorizada', 'Quema sin autorización'],
            hint: 'El fuego es uno de los impactos prediales señalados por el informe del CONICET.' },
          { k: 'rolado', label: '¿Hace rolado o control de arbustivas?', tipo: 'sino' },
          { k: 'roladoMetodo', label: 'Método y frecuencia', tipo: 'texto', cuando: (d) => d.rolado === 'Sí' },
          { k: 'obsForrajes', label: 'Observaciones y limitantes', tipo: 'textoLargo' }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 4 -------
  {
    id: 'agua', titulo: 'Agua para el ganado', tituloCorto: 'Agua', icono: 'ti-droplet',
    grupos: [
      {
        titulo: 'Fuentes y distribución',
        campos: [
          { k: 'fuentesAgua', label: 'Fuentes de agua', tipo: 'multi', firma: true, otro: true,
            opciones: ['Perforación', 'Pozo calzado', 'Represa / tajamar', 'Aljibe', 'Río o arroyo', 'Acueducto', 'Laguna', 'Otra'] },
          { k: 'cantidadAguadas', label: 'Cantidad de aguadas', tipo: 'numero', unidad: 'n°', fila: 2 },
          { k: 'distanciaMaxAguada', label: 'Distancia máxima a una aguada', tipo: 'numero', unidad: 'm', fila: 2,
            hint: 'Determina cuánto del campo se pastorea de forma pareja.' },
          { k: 'fuentesCercadas', label: '¿Las fuentes naturales están cercadas?', tipo: 'sino', cuando: tieneFuenteNatural },
          { k: 'disponibilidadSeca', label: 'Disponibilidad en época seca', tipo: 'lista', firma: true,
            opciones: ['Suficiente', 'Limitada', 'Crítica'] },
          { k: 'sistemaBombeo', label: 'Sistema de bombeo', tipo: 'lista',
            opciones: ['Eléctrico de red', 'Solar', 'Molino', 'Generador', 'Sin bombeo'] }
        ]
      },
      {
        titulo: 'Calidad del agua',
        campos: [
          { k: 'tieneAnalisisAgua', label: '¿Tiene análisis de calidad del agua?', tipo: 'sino' },
          { k: 'anioAnalisisAgua', label: 'Año del análisis', tipo: 'numero', fila: 2, cuando: (d) => d.tieneAnalisisAgua === 'Sí' },
          { k: 'salesTotales', label: 'Sales totales', tipo: 'numero', unidad: 'g/L', fila: 2, cuando: (d) => d.tieneAnalisisAgua === 'Sí' },
          { k: 'sulfatos', label: 'Sulfatos', tipo: 'numero', unidad: 'mg/L', fila: 2, cuando: (d) => d.tieneAnalisisAgua === 'Sí' },
          { k: 'arsenico', label: 'Arsénico', tipo: 'numero', unidad: 'mg/L', fila: 2, cuando: (d) => d.tieneAnalisisAgua === 'Sí' },
          { k: 'analisisAguaArchivo', label: 'Archivo del análisis', tipo: 'archivo', acepta: 'imagen-pdf',
            cuando: (d) => d.tieneAnalisisAgua === 'Sí' }
        ]
      }
    ]
  },

  // --------------------------------------------------- 5 a 13 (próxima tanda)
  { id: 'suelo', titulo: 'Suelo y vegetación', tituloCorto: 'Suelo', icono: 'ti-mountain', pendiente: true },
  { id: 'monte', titulo: 'Monte nativo y biodiversidad', tituloCorto: 'Monte', icono: 'ti-trees', pendiente: true,
    cuando: (d) => d.monteNativo === 'Sí' },
  { id: 'bienestar', titulo: 'Bienestar animal y sanidad', tituloCorto: 'Bienestar', icono: 'ti-heart', pendiente: true },
  { id: 'ambiente', titulo: 'Ambiente, residuos y energía', tituloCorto: 'Ambiente', icono: 'ti-recycle', pendiente: true },
  { id: 'personas', titulo: 'Personas y gestión', tituloCorto: 'Personas', icono: 'ti-users', pendiente: true },
  { id: 'propuesta', titulo: 'Propuesta de mejora', tituloCorto: 'Propuesta', icono: 'ti-bulb', pendiente: true },
  { id: 'impacto', titulo: 'Impacto', tituloCorto: 'Impacto', icono: 'ti-chart-line', pendiente: true },
  { id: 'seguimiento', titulo: 'Seguimiento', tituloCorto: 'Seguim.', icono: 'ti-checklist', pendiente: true },
  { id: 'fotos', titulo: 'Fotos', tituloCorto: 'Fotos', icono: 'ti-camera', especial: 'fotos' },
  { id: 'resumen', titulo: 'Resumen', tituloCorto: 'Resumen', icono: 'ti-list-check', especial: 'resumen' },
  { id: 'firmas', titulo: 'Firmas', tituloCorto: 'Firmas', icono: 'ti-signature', especial: 'firmas' },
  { id: 'historial', titulo: 'Historial', tituloCorto: 'Historial', icono: 'ti-history', especial: 'historial' }
];

// ============================================================================
// VALIDACIONES CRUZADAS
// ============================================================================
// nivel 'error' impide firmar; nivel 'aviso' solo advierte (en pantalla, en el
// PDF y en la Conformidad Técnica) pero deja firmar.
const REGLAS = [
  { nivel: 'error',
    cuando: (d) => n(d.superficieGanadera) > 0 && n(d.superficieTotal) > 0 && n(d.superficieGanadera) > n(d.superficieTotal),
    mensaje: 'La superficie ganadera no puede ser mayor que la superficie total.' },

  { nivel: 'error',
    cuando: (d) => {
      const suma = TIPOS_VEGETACION.reduce((s, t) => s + n((d.superficieVegetacion || {})[t]), 0);
      return suma > 0 && n(d.superficieTotal) > 0 && suma > n(d.superficieTotal) * 1.001;
    },
    mensaje: 'La suma de las superficies por tipo de vegetación supera la superficie total.' },

  { nivel: 'error', cuando: (d) => n(d.pctPrenez) < 0 || n(d.pctPrenez) > 100, mensaje: 'El % de preñez tiene que estar entre 0 y 100.' },
  { nivel: 'error', cuando: (d) => n(d.pctDestete) < 0 || n(d.pctDestete) > 100, mensaje: 'El % de destete tiene que estar entre 0 y 100.' },
  { nivel: 'error', cuando: (d) => n(d.pctMortandad) < 0 || n(d.pctMortandad) > 100, mensaje: 'El % de mortandad tiene que estar entre 0 y 100.' },

  { nivel: 'aviso',
    cuando: (d) => n(d.pctDestete) > 0 && n(d.pctPrenez) > 0 && n(d.pctDestete) > n(d.pctPrenez),
    mensaje: 'El % de destete es mayor que el % de preñez. Revisá los dos datos.' },

  { nivel: 'aviso',
    cuando: (d) => {
      const ref = P.CARGA_REFERENCIA[d.ecorregion];
      const carga = Number(cargaAnimal(d)) || 0;
      return !!ref && carga > ref.alta;
    },
    mensaje: (d) => `La carga de ${cargaAnimal(d)} EV/ha está por encima de la referencia para ${d.ecorregion} (hasta ${P.CARGA_REFERENCIA[d.ecorregion].alta} EV/ha). Umbral provisorio, a confirmar por el área técnica.` },

  { nivel: 'aviso',
    cuando: (d) => d.usoFuego === 'Quema sin autorización',
    mensaje: 'Se declaró quema sin autorización. Queda destacado en el PDF y en la Conformidad Técnica.',
    destacar: true },

  { nivel: 'aviso',
    cuando: (d) => n(d.salesTotales) > P.UMBRALES_AGUA.salesTotales.limite,
    mensaje: (d) => `Las sales totales (${d.salesTotales} g/L) superan el límite de referencia de ${P.UMBRALES_AGUA.salesTotales.limite} g/L para bovinos de carne. Umbral provisorio.` },

  { nivel: 'aviso',
    cuando: (d) => n(d.arsenico) > P.UMBRALES_AGUA.arsenico.limite,
    mensaje: (d) => `El arsénico (${d.arsenico} mg/L) supera el límite de referencia de ${P.UMBRALES_AGUA.arsenico.limite} mg/L. Umbral provisorio.` }
];

module.exports = {
  SOLAPAS, REGLAS,
  MESES, CATEGORIAS_RODEO, TIPOS_VEGETACION,
  evTotales, cargaAnimal, cabezasTotales, haceCria
};
