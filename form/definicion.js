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
const CATEGORIAS_RODEO = ['Vacas', 'Vaquillonas', 'Toros', 'Terneros/as al pie', 'Terneros/as',
  'Novillitos', 'Novillos', 'Novillos en terminación', 'Vacas de refugo'];
// Lo que lee el técnico. La clave guardada no cambia, así los diagnósticos ya
// cargados conservan sus datos.
const ETIQUETAS_RODEO = {
  'Terneros/as al pie': 'Terneros/as al pie de la madre',
  'Terneros/as': 'Terneros/as destetados (hasta 1 año)',
  'Novillitos': 'Novillitos (1 a 2 años)',
  'Novillos': 'Novillos (más de 2 años o 300 kg)',
  'Novillos en terminación': 'Novillos en terminación (más de 400 kg)'
};
// Clases de capacidad de uso, resumidas de la planilla de Córdoba.
const CAPACIDAD_USO = [
  'I — sin limitaciones o muy leves',
  'II — algunas limitaciones, cultivable con cuidados moderados',
  'III — limitaciones severas, cultivable con conservación especial',
  'IV — limitaciones muy severas, cultivo solo ocasional',
  'V — exceso de agua o piedras: pasturas y forestales',
  'VI — limitaciones graves: pasturas adaptadas y campo natural',
  'VII — limitaciones muy graves: casi solo pastoreo y forestación',
  'VIII — sin uso productivo: conservación y recreación'
];
const TRAMITE = ['Sí, actualizado', 'Sí, sin actualizar', 'No'];
const TIPOS_VEGETACION = [
  'Pastizal natural', 'Monte nativo con ganado', 'Monte nativo sin ganado (reserva)',
  'Pasturas implantadas', 'Verdeos', 'Agricultura', 'Improductivo'
];

const GRADO_EROSION = ['No se observa', 'Leve', 'Moderada', 'Severa'];
const ESCALA_5 = ['1 — muy pobre', '2 — pobre', '3 — regular', '4 — bueno', '5 — muy bueno'];
const CATEGORIAS_OTBN = ['Rojo (I) — alto valor de conservación', 'Amarillo (II) — uso sostenible', 'Verde (III) — transformable', 'No sabe'];
const TEXTURAS_SUELO = [
  'Arenoso', 'Areno francoso', 'Franco arenoso', 'Franco', 'Franco limoso', 'Limoso',
  'Franco arcillo arenoso', 'Franco arcilloso', 'Franco arcillo limoso',
  'Arcillo arenoso', 'Arcillo limoso', 'Arcilloso'
];

const n = (v) => (String(v ?? '').trim() === '' ? 0 : Number(v) || 0);
// "Hace cría" habilita las preguntas de servicio, preñez y destete.
const haceCria = (d) => (d.actividad || []).some((a) => a === 'Cría' || a === 'Ciclo completo');
const esCordoba = (d) => d.provincia === 'Córdoba';
const terminaACorral = (d) => (d.actividad || []).includes('Terminación a corral');
const tieneTramite = (k) => (d) => /^Sí/.test(d[k] || '');
const hayPlagas = (d) => /^Hay/.test(d.plagas || '');
const pastoreoRotativo = (d) => ['Rotativo', 'Rotativo intensivo (PRV)', 'Pastoreo planificado / manejo holístico'].includes(d.sistemaPastoreo);
const tieneFuenteNatural = (d) => (d.fuentesAgua || []).some((f) => ['Río o arroyo', 'Laguna'].includes(f));
// El módulo regenerativo se activa desde la solapa Establecimiento y agrega
// a cada sitio de observación los indicadores del Índice de Salud Ecológica
// del estándar GRASS 6.0, el mismo que adoptó Córdoba.
const esRegenerativo = (d) => d.regenerativo === 'Sí';
const tieneAnalisisSuelo = (d) => d.analisisSuelo === 'Posee';

// Nomenclador de inversiones: las subcategorías dependen de la categoría
// elegida en la misma fila.
function subcategoriasDe(valorCategoria) {
  const cat = P.NOMENCLADOR.find((c) => `${c.n1} — ${c.label}` === valorCategoria);
  return cat ? cat.items.map((i) => `${i.n2} — ${i.label}`) : [];
}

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
// --- Índice de Salud Ecológica por sitio (estándar GRASS 6.0) -----------
// ISE 1 suma los 15 indicadores; ISE 2 le agrega la estructura. Son los que
// usa Córdoba para leer la tendencia del campo.
// El índice es una suma: con indicadores sin cargar daría un número que no
// significa nada, así que solo se informa cuando están todos.
function iseSuma(item, conEstructura) {
  const inds = conEstructura ? P.ISE_INDICADORES.concat([P.ISE_ESTRUCTURA]) : P.ISE_INDICADORES;
  const puntos = inds.map((ind) => P.puntajeISE((item || {})[ind.k])).filter((pt) => pt !== null);
  return { cargados: puntos.length, de: inds.length, completo: puntos.length === inds.length, total: puntos.reduce((a, b) => a + b, 0) };
}
const ise1 = (d, item) => { const v = iseSuma(item, false); return v.completo ? String(v.total) : ''; };
const ise2 = (d, item) => { const v = iseSuma(item, true); return v.completo ? String(v.total) : ''; };
// Lectura del ISE 2 según los tramos del documento de Córdoba.
function iseLectura(d, item) {
  const v = iseSuma(item, true);
  if (!v.cargados) return '';
  if (!v.completo) return `Incompleto: ${v.cargados} de ${v.de} indicadores cargados`;
  const tramo = P.ISE_INTERPRETACION.find((t) => (t.masDe !== undefined ? v.total > t.masDe : v.total >= t.desde));
  return `${v.total} puntos — ${tramo.etiqueta}`;
}

// Porcentaje del proyecto que queda como reserva sin ganado (referencia MBGI: 10 %).
function pctReserva(d) {
  const total = n(d.superficieTotal);
  const res = n(d.areaReserva);
  return total && res ? ((res / total) * 100).toFixed(1) : '';
}
// Porcentaje del área amarilla ocupada por banco forrajero (referencia: hasta 10 %).
function pctBancoForrajero(d) {
  const amarillo = n((d.otbn || {})['Amarillo (II) — uso sostenible']);
  const banco = n(d.bancoForrajeroHa);
  return amarillo && banco ? ((banco / amarillo) * 100).toFixed(1) : '';
}

// --- semáforo por provincia ---
// Devuelve { color, provincia, detalle } o null si la provincia no fija
// umbral para ese dato o el dato no está cargado.
const conSemaforo = (k, valor) => (d, item) => {
  const u = (P.UMBRALES_PROVINCIA[d.provincia] || {})[k];
  return u ? valor(u, d, item) : null;
};
const cifra = (v) => (String(v ?? '').trim() === '' ? NaN : Number(v));
const semNumero = (k, leer) => conSemaforo(k, (u, d, item) => {
  const v = cifra(leer(d, item));
  if (Number.isNaN(v)) return null;
  const alto = u.mejor === 'alto';
  const color = (alto ? v > u.verde : v < u.verde) ? 'verde' : (alto ? v < u.rojo : v > u.rojo) ? 'rojo' : 'amarillo';
  const mas = `más de ${alto ? u.verde : u.rojo} ${u.unidad}`, menos = `menos de ${alto ? u.rojo : u.verde} ${u.unidad}`;
  return { color, provincia: d.provincia, detalle: alto ? `verde: ${mas}; rojo: ${menos}` : `verde: ${menos}; rojo: ${mas}` };
});
const DETALLE_SERVICIO = 'verde: estacionado hasta 3 meses; amarillo: de 4 a 6; rojo: continuo';
const semServicio = conSemaforo('mesesServicio', (u, d) => (d.servicio === 'Continuo'
  ? { color: 'rojo', provincia: d.provincia, detalle: DETALLE_SERVICIO } : null));
const semMeses = conSemaforo('mesesServicio', (u, d) => {
  const meses = (d.mesesServicio || []).length;
  if (!meses || meses > u.amarilloHasta) return null;
  return { color: meses <= u.verdeHasta ? 'verde' : 'amarillo', provincia: d.provincia, detalle: DETALLE_SERVICIO };
});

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
          { k: 'regenerativo', label: '¿El establecimiento aplica o busca manejo regenerativo?', tipo: 'sino',
            hint: 'Si la respuesta es Sí, la solapa "Suelo y vegetación" pide además, en cada sitio, los 16 indicadores del Índice de Salud Ecológica del estándar GRASS 6.0 (el que usa Córdoba).' },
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
            filas: CATEGORIAS_RODEO, etiquetasFilas: ETIQUETAS_RODEO, columnas: [{ k: 'cabezas', label: 'Cabezas', tipo: 'numero', unidad: 'cabezas' }], totalizar: true,
            hint: 'Hay que cargar al menos una categoría. El ternero al pie no suma EV: ya está incluido en la vaca.' },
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
          { k: 'servicio', label: 'Servicio', tipo: 'lista', opciones: ['Estacionado', 'Continuo'], semaforo: semServicio },
          { k: 'mesesServicio', label: 'Meses de servicio', tipo: 'multi', opciones: MESES, semaforo: semMeses,
            cuando: (d) => d.servicio === 'Estacionado' },
          { k: 'diagnosticoPrenez', label: 'Diagnóstico de preñez', tipo: 'lista',
            opciones: ['Tacto', 'Ecografía', 'No se hace'] },
          { k: 'pctPrenez', label: '% de preñez del último año', tipo: 'numero', unidad: '%', fila: 2, semaforo: semNumero('pctPrenez', (d) => d.pctPrenez),
            cuando: (d) => d.diagnosticoPrenez === 'Tacto' || d.diagnosticoPrenez === 'Ecografía' },
          { k: 'pctDestete', label: '% de destete del último año', tipo: 'numero', unidad: '%', fila: 2, semaforo: semNumero('pctDestete', (d) => d.pctDestete) },
          { k: 'tipoDestete', label: 'Tipo de destete', tipo: 'multi',
            opciones: ['Tradicional (6-8 meses)', 'Anticipado', 'Precoz'] },
          { k: 'pesoDestete', label: 'Peso promedio al destete', tipo: 'numero', unidad: 'kg', semaforo: semNumero('pesoDestete', (d) => d.pesoDestete) }
        ]
      },
      {
        titulo: 'Resultados y comercialización',
        campos: [
          { k: 'pctMortandad', label: '% de mortandad anual', tipo: 'numero', unidad: '%', fila: 2, semaforo: semNumero('pctMortandad', (d) => d.pctMortandad) },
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

  // ---------------------------------------------------------------- 5 -------
  {
    id: 'suelo', titulo: 'Suelo y vegetación', tituloCorto: 'Suelo', icono: 'ti-mountain',
    grupos: [
      {
        titulo: 'Sitios de observación',
        campos: [
          { k: 'sitios', label: 'Sitios observados', tipo: 'repetidor', firma: true,
            etiquetaItem: 'sitio', campoTitulo: 'nombre',
            hint: 'Un sitio por ambiente o potrero tipo. Hay que cargar al menos uno, con el nombre y el suelo desnudo.',
            campos: [
              { k: 'nombre', label: 'Nombre del sitio', tipo: 'texto', firma: true },
              { k: 'ambiente', label: 'Ambiente', tipo: 'texto', fila: 2 },
              { k: 'coordenadas', label: 'Coordenadas', tipo: 'coordenadas' },
              { k: 'fotoPanoramica', label: 'Foto panorámica', tipo: 'foto', fila: 2,
                hint: 'Desde un punto fácil de volver a encontrar. En cada visita, sacala parado en el mismo lugar y mirando para el mismo lado.' },
              { k: 'fotoSuelo', label: 'Foto del suelo de cerca', tipo: 'foto', fila: 2,
                hint: 'Con la cámara inclinada a 45°, para que se vean la cobertura y el mantillo.' },

              { k: 'sueloDesnudo', label: 'Suelo desnudo', tipo: 'lista', firma: true, cuando: (d) => !esRegenerativo(d),
                opciones: ['< 10 %', '10-30 %', '30-60 %', '> 60 %'] },
              { k: 'mantillo', label: 'Mantillo', tipo: 'lista', cuando: (d) => !esRegenerativo(d),
                opciones: ['Abundante e incorporándose', 'Escaso', 'Ausente'] },
              { k: 'encostramiento', label: 'Encostramiento', tipo: 'lista', opciones: ['No', 'Leve', 'Marcado'], cuando: (d) => !esRegenerativo(d) },
              { k: 'erosionHidrica', label: 'Erosión hídrica', tipo: 'lista', opciones: GRADO_EROSION, cuando: (d) => !esRegenerativo(d) },
              { k: 'erosionEolica', label: 'Erosión eólica', tipo: 'lista', opciones: GRADO_EROSION, cuando: (d) => !esRegenerativo(d) },
              { k: 'descomposicionBostas', label: 'Descomposición de bostas', tipo: 'lista', cuando: (d) => !esRegenerativo(d),
                opciones: ['Rápida (bostas incorporadas)', 'Lenta', 'No se degradan'] },
              { k: 'gruposFuncionales', label: 'Grupos funcionales presentes', tipo: 'multi', cuando: (d) => !esRegenerativo(d),
                opciones: ['Gramíneas perennes estivales', 'Gramíneas perennes invernales',
                  'Leguminosas y hierbas', 'Arbustivas', 'Árboles'] },

              // --- módulo regenerativo: Índice de Salud Ecológica (GRASS 6.0) ---
              { k: 'notaIse', tipo: 'nota', cuando: esRegenerativo,
                label: 'Monitoreo según el estándar GRASS 6.0 (Borelli et al. 2025; Ovis 21, Escuela de Regeneración y RUUTS), el mismo que adoptó Córdoba. En cada indicador, 1 es la mejor condición; al lado de cada opción está el puntaje que aporta al índice.' },
              { k: 'biomasa', label: 'Biomasa disponible', tipo: 'numero', unidad: 'kg MS/ha', fila: 2, cuando: esRegenerativo },
              { k: 'calidadForraje', label: 'Calidad del forraje', tipo: 'lista', opciones: ['1', '2', '3', '4', '5'], fila: 2,
                cuando: esRegenerativo, hint: 'Puntaje de 1 a 5. La planilla de Córdoba no aclara si 1 es la mejor o la peor calidad: hasta confirmarlo, usá el mismo criterio en todos los sitios.' },
              { k: 'patronUso', label: 'Patrón de uso', tipo: 'lista', opciones: P.PATRON_USO, fila: 2, cuando: esRegenerativo },
              { k: 'intensidadUso', label: 'Intensidad de uso', tipo: 'lista', opciones: P.INTENSIDAD_USO, fila: 2, cuando: esRegenerativo },

              { k: 'iseCanopeo', label: 'Abundancia del canopeo vivo', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[0]), fila: 2, cuando: esRegenerativo },
              { k: 'iseOrganismos', label: 'Organismos vivos y microfauna', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[1]), fila: 2, cuando: esRegenerativo },
              { k: 'iseGf1', label: 'GF1 — Pastos perennes de verano', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[2]), fila: 2, cuando: esRegenerativo },
              { k: 'iseGf2', label: 'GF2 — Pastos perennes de invierno', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[3]), fila: 2, cuando: esRegenerativo },
              { k: 'iseGf3', label: 'GF3 — Hierbas y leguminosas', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[4]), fila: 2, cuando: esRegenerativo },
              { k: 'iseGf4', label: 'GF4 — Árboles y arbustos', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[5]), fila: 2, cuando: esRegenerativo },
              { k: 'iseDeseables', label: 'Especies raras contextualmente deseables', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[6]), fila: 2, cuando: esRegenerativo },
              { k: 'iseIndeseables', label: 'Especies contextualmente indeseables', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[7]), fila: 2, cuando: esRegenerativo },
              { k: 'iseMantillo', label: 'Mantillo (cobertura)', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[8]), fila: 2, cuando: esRegenerativo },
              { k: 'iseIncorpMantillo', label: 'Incorporación del mantillo', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[9]), fila: 2, cuando: esRegenerativo },
              { k: 'iseBostas', label: 'Descomposición de bostas', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[10]), fila: 2, cuando: esRegenerativo },
              { k: 'iseSueloDesnudo', label: 'Suelo desnudo (puntaje)', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[11]), fila: 2, cuando: esRegenerativo, firma: true },
              { k: 'iseEncostramiento', label: 'Encostramiento (puntaje)', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[12]), fila: 2, cuando: esRegenerativo },
              { k: 'iseErosionEolica', label: 'Erosión eólica (puntaje)', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[13]), fila: 2, cuando: esRegenerativo },
              { k: 'iseErosionHidrica', label: 'Erosión hídrica (puntaje)', tipo: 'lista', opciones: P.opcionesISE(P.ISE_INDICADORES[14]), fila: 2, cuando: esRegenerativo },
              { k: 'iseEstructura', label: 'Estructura', tipo: 'lista', opciones: P.opcionesISE(P.ISE_ESTRUCTURA), fila: 2, cuando: esRegenerativo },

              { k: 'ise1', label: 'Índice de Salud Ecológica 1', tipo: 'calculado', calc: ise1, unidad: 'puntos', fila: 2, cuando: esRegenerativo },
              { k: 'ise2', label: 'Índice de Salud Ecológica 2', tipo: 'calculado', calc: ise2, unidad: 'puntos', fila: 2, cuando: esRegenerativo, semaforo: semNumero('ise2', ise2) },
              { k: 'iseLectura', label: 'Lectura del índice', tipo: 'calculado', calc: iseLectura, cuando: esRegenerativo,
                hint: 'Tramos del documento de Córdoba: más de 60 campo regenerado; 30 a 60 leve a moderadamente por debajo; 0 a 30 moderadamente alejado; por debajo de 0, campo en degradación.' },

              { k: 'esLargoPlazo', label: '¿Es un sitio fijo de largo plazo?', tipo: 'sino', cuando: esRegenerativo,
                hint: 'Los sitios de largo plazo se vuelven a medir cada 5 años, siempre en el mismo punto GPS.' },
              { k: 'infiltracion', label: 'Tasa de infiltración', tipo: 'numero', unidad: 'mm/h', fila: 2,
                cuando: (d, it) => esRegenerativo(d) && it && it.esLargoPlazo === 'Sí' },
              { k: 'carbonoSueloSitio', label: 'Carbono del suelo', tipo: 'numero', unidad: '%', fila: 2,
                cuando: (d, it) => esRegenerativo(d) && it && it.esLargoPlazo === 'Sí' },
              { k: 'biodiversidad', label: 'Índice de biodiversidad', tipo: 'texto',
                cuando: (d, it) => esRegenerativo(d) && it && it.esLargoPlazo === 'Sí' },

              { k: 'obsSitio', label: 'Observaciones del sitio', tipo: 'textoLargo' }
            ] }
        ]
      },
      {
        titulo: 'Vegetación del establecimiento',
        campos: [
          { k: 'especiesIndeseables', label: 'Especies indeseables o invasoras', tipo: 'texto' },
          { k: 'arbustizacion', label: 'Arbustización (fachinal)', tipo: 'lista', opciones: ['Sin arbustización', 'Moderada', 'Severa'] }
        ]
      },
      {
        titulo: 'Capacidad de uso del suelo',
        campos: [
          { k: 'capacidadUso', label: 'Clases de capacidad de uso presentes', tipo: 'multi', opciones: CAPACIDAD_USO,
            hint: 'Se puede marcar más de una. Si no la conocés, dejalo vacío: figura en las cartas de suelos del INTA.' }
        ]
      },
      {
        titulo: 'Análisis de suelo',
        campos: [
          { k: 'analisisSuelo', label: '¿Tiene análisis de suelo?', tipo: 'lista', opciones: ['Posee', 'No posee'] },
          { k: 'anioAnalisisSuelo', label: 'Año del análisis', tipo: 'numero', fila: 2, cuando: tieneAnalisisSuelo },
          { k: 'materiaOrganica', label: 'Materia orgánica', tipo: 'numero', unidad: '%', fila: 2, cuando: tieneAnalisisSuelo },
          { k: 'carbonoOrganico', label: 'Carbono orgánico', tipo: 'numero', unidad: '%', fila: 2, cuando: tieneAnalisisSuelo },
          { k: 'fosforo', label: 'Fósforo', tipo: 'numero', unidad: 'ppm', fila: 2, cuando: tieneAnalisisSuelo },
          { k: 'phSuelo', label: 'pH', tipo: 'numero', fila: 2, cuando: tieneAnalisisSuelo },
          { k: 'conductividadElectrica', label: 'Conductividad eléctrica', tipo: 'numero', unidad: 'dS/m', fila: 2, cuando: tieneAnalisisSuelo },
          { k: 'analisisSueloArchivo', label: 'Archivo del análisis', tipo: 'archivo', acepta: 'imagen-pdf', cuando: tieneAnalisisSuelo },
          { k: 'textura', label: 'Textura del suelo', tipo: 'lista', opciones: TEXTURAS_SUELO,
            hint: 'Si no hay análisis, estimala a campo.' }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 6 -------
  {
    id: 'monte', titulo: 'Monte nativo y biodiversidad', tituloCorto: 'Monte', icono: 'ti-trees',
    cuando: (d) => d.monteNativo === 'Sí',
    grupos: [
      {
        titulo: 'Ordenamiento y plan de manejo',
        campos: [
          { k: 'otbn', label: 'Categorías del OTBN en el predio', tipo: 'tablaFija', firma: true,
            filas: CATEGORIAS_OTBN, columnas: [{ k: 'ha', label: 'Hectáreas', tipo: 'numero', unidad: 'ha' }], totalizar: true,
            hint: 'Ley 26.331. Rojo (I): sin transformación. Amarillo (II): uso sostenible, admite silvopastoril. Verde (III): puede transformarse.' },
          { k: 'planManejo', label: '¿Tiene plan de manejo aprobado (Ley 26.331 / MBGI)?', tipo: 'lista', firma: true,
            opciones: ['Aprobado', 'En trámite', 'No tiene'] },
          { k: 'supSilvopastoril', label: 'Superficie bajo uso silvopastoril', tipo: 'numero', unidad: 'ha', fila: 2 },
          { k: 'coberturaCopas', label: 'Cobertura de copas estimada', tipo: 'numero', unidad: '%', fila: 2,
            hint: 'La norma nacional no fija un mínimo de cobertura de copas: dice que el umbral "deberá definirse regionalmente". La referencia chaqueña de 30 % o 140 árboles/ha sale de la propuesta de Salta ante el CFA, no de la Resolución Conjunta 2/2022.' }
        ]
      },
      {
        titulo: 'Trámites ante la Dirección de Bosques de Córdoba',
        cuando: esCordoba,
        campos: [
          { k: 'cbaAutorizacion', label: '¿Tiene autorización de la Dirección de Bosques para las actividades que hace en el monte?', tipo: 'lista', opciones: TRAMITE },
          { k: 'cbaAutorizacionExp', label: 'N° de expediente de la autorización', tipo: 'texto', cuando: tieneTramite('cbaAutorizacion') },
          { k: 'cbaPlanConservacion', label: '¿Presentó plan de conservación para cobrar por servicios ambientales (Ley 9814)?', tipo: 'lista', opciones: TRAMITE },
          { k: 'cbaPlanConservacionExp', label: 'N° de expediente del plan de conservación', tipo: 'texto', cuando: tieneTramite('cbaPlanConservacion') },
          { k: 'cbaPlanManejo', label: '¿Presentó plan de manejo de bosque nativo (Ley 9814)?', tipo: 'lista', opciones: TRAMITE },
          { k: 'cbaPlanManejoExp', label: 'N° de expediente del plan de manejo', tipo: 'texto', cuando: tieneTramite('cbaPlanManejo') },
          { k: 'cbaOtroAntecedente', label: '¿Tiene otro antecedente ante el Ministerio de Ambiente y Economía Circular?', tipo: 'sino' },
          { k: 'cbaOtroAntecedenteDetalle', label: 'Área y N° de trámite o expediente', tipo: 'texto', cuando: (d) => d.cbaOtroAntecedente === 'Sí' }
        ]
      },
      {
        titulo: 'Conservación dentro del predio',
        campos: [
          { k: 'coberturaArbustiva', label: 'Cobertura arbustiva remanente tras la intervención', tipo: 'numero', unidad: '%',
            cuando: (d) => d.rolado === 'Sí',
            hint: 'La Resolución Conjunta 2/2022 exige conservar al menos el 30 % de la cobertura arbustiva por hectárea de bosque nativo intervenida. Es el único valor numérico que fija la norma nacional.' },
          { k: 'regeneracionLenosas', label: 'Regeneración de leñosas (renovales)', tipo: 'lista',
            opciones: ['Abundante', 'Escasa', 'No se observa'] },
          { k: 'areaReserva', label: 'Área de reserva sin ganado', tipo: 'numero', unidad: 'ha', fila: 2 },
          { k: 'pctReserva', label: 'Reserva sobre la superficie total', tipo: 'calculado', calc: pctReserva, unidad: '%', fila: 2,
            hint: 'Referencia MBGI: 10 % (20 % con pendientes mayores al 7 %).' },
          { k: 'clausuras', label: '¿Tiene clausuras para recuperación?', tipo: 'sino' },
          { k: 'clausurasHa', label: 'Superficie de clausuras', tipo: 'numero', unidad: 'ha', cuando: (d) => d.clausuras === 'Sí' },
          { k: 'bancoForrajeroHa', label: 'Banco forrajero en área amarilla', tipo: 'numero', unidad: 'ha', fila: 2 },
          { k: 'pctBancoForrajero', label: 'Banco forrajero sobre el área amarilla', tipo: 'calculado', calc: pctBancoForrajero, unidad: '%', fila: 2,
            hint: 'Referencia MBGI: hasta 10 % del amarillo (a confirmar).' }
        ]
      },
      {
        titulo: 'Intervenciones y presiones',
        campos: [
          { k: 'desmonte5', label: 'Desmonte en los últimos 5 años', tipo: 'lista', firma: true,
            opciones: ['No', 'Sí, con autorización', 'Sí, sin autorización'] },
          { k: 'incendios5', label: '¿Hubo incendios en los últimos 5 años?', tipo: 'sino' },
          { k: 'incendios5Ha', label: 'Superficie afectada por incendios', tipo: 'numero', unidad: 'ha', cuando: (d) => d.incendios5 === 'Sí' },
          { k: 'aprovechamientoForestal', label: '¿Hace aprovechamiento forestal?', tipo: 'sino' },
          { k: 'aprovechamientoDetalle', label: 'Detalle del aprovechamiento', tipo: 'texto', cuando: (d) => d.aprovechamientoForestal === 'Sí' }
        ]
      },
      {
        titulo: 'Fauna',
        campos: [
          { k: 'caza', label: 'Caza', tipo: 'lista', opciones: ['Prohibida y controlada', 'Se permite', 'No se controla'],
            hint: 'El esquema MBGI de Salta prohíbe la caza.' },
          { k: 'controlPerros', label: '¿Hay control de perros?', tipo: 'sino' },
          { k: 'faunaSilvestre', label: 'Fauna silvestre observada', tipo: 'textoLargo' },
          { k: 'corredores', label: '¿Hay corredores o conexión con áreas protegidas?', tipo: 'sino' },
          { k: 'corredoresDetalle', label: 'Detalle de la conexión', tipo: 'texto', cuando: (d) => d.corredores === 'Sí' }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 7 -------
  {
    id: 'bienestar', titulo: 'Bienestar animal y sanidad', tituloCorto: 'Bienestar', icono: 'ti-heart',
    grupos: [
      {
        titulo: 'Sanidad',
        campos: [
          { k: 'planSanitario', label: '¿Tiene plan sanitario con veterinario?', tipo: 'sino', firma: true },
          { k: 'vacunacionSenasa', label: '¿Vacunaciones obligatorias del SENASA al día?', tipo: 'sino', firma: true },
          { k: 'desparasitacion', label: 'Criterio de desparasitación', tipo: 'lista',
            opciones: ['Por calendario', 'Por diagnóstico (HPG)', 'No desparasita'] },
          { k: 'registroAntibioticos', label: '¿Registra el uso de antibióticos y los tiempos de retiro?', tipo: 'sino',
            hint: 'Uso responsable de fármacos — principio de salud y bienestar animal de la MACS.' },
          { k: 'causasMortandad', label: 'Principales causas de mortandad', tipo: 'textoLargo' }
        ]
      },
      {
        titulo: 'Gestión de cadáveres',
        campos: [
          { k: 'manejoCadaveres', label: '¿Qué se hace con los animales muertos en el campo?', tipo: 'lista',
            opciones: ['Entierro con cal', 'Fosa sin tapar', 'Ningún manejo'] },
          { k: 'res284', label: '¿Conoce la Resolución 284/21 de Córdoba sobre gestión de cadáveres en producción intensiva?', tipo: 'lista',
            opciones: ['Sí, y la aplico', 'Sí, pero no la aplico', 'No'], cuando: (d) => esCordoba(d) && terminaACorral(d) },
          { k: 'res284Metodo', label: 'Método que usa', tipo: 'multi', otro: true,
            opciones: ['Enterramiento en fosa sanitaria', 'Compostaje en pilas o hileras', 'Compostaje en celdas', 'Compostaje automatizado', 'Otro'],
            cuando: (d) => esCordoba(d) && terminaACorral(d) && d.res284 === 'Sí, y la aplico' }
        ]
      },
      {
        titulo: 'Plagas y vectores',
        campos: [
          { k: 'plagas', label: '¿Hay plagas, vectores o especies animales indeseables?', tipo: 'lista',
            opciones: ['No hay', 'Hay, controladas', 'Hay, sin controlar'] },
          { k: 'plagasTipo', label: '¿Cuáles?', tipo: 'multi', otro: true, opciones: ['Moscas', 'Garrapata', 'Roedores', 'Otra'], cuando: hayPlagas },
          { k: 'plagasControl', label: 'Tipo de control', tipo: 'lista', opciones: ['Físico', 'Químico', 'Físico y químico'], cuando: hayPlagas,
            hint: 'Físico: control de malezas, eliminación de criaderos y focos de alimentación, depredadores. Si no se hace ninguno, dejalo vacío.' }
        ]
      },
      {
        titulo: 'Bienestar animal',
        campos: [
          { k: 'sombra', label: 'Sombra disponible', tipo: 'lista',
            opciones: ['Natural suficiente', 'Artificial', 'Insuficiente', 'No hay'] },
          { k: 'instalacionesManejo', label: 'Instalaciones de manejo (manga, corrales)', tipo: 'lista',
            opciones: ['Adecuadas', 'Regulares', 'Inadecuadas'] },
          { k: 'picana', label: 'Uso de picana eléctrica', tipo: 'lista', opciones: ['No se usa', 'Ocasional', 'Habitual'] },
          { k: 'castracionDescorne', label: 'Castración y descorne', tipo: 'lista',
            opciones: ['Con analgesia', 'Sin analgesia', 'No se realizan'] },
          { k: 'personalCapacitadoBienestar', label: '¿El personal está capacitado en bienestar animal?', tipo: 'sino' }
        ]
      },
      {
        titulo: 'Trazabilidad',
        campos: [
          { k: 'trazabilidad', label: 'Identificación y trazabilidad', tipo: 'multi',
            opciones: ['Caravana oficial', 'DT-e', 'Registros propios'] }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 8 -------
  {
    id: 'ambiente', titulo: 'Ambiente, residuos y energía', tituloCorto: 'Ambiente', icono: 'ti-recycle',
    grupos: [
      {
        titulo: 'Prevención de incendios',
        campos: [
          { k: 'prevencionIncendios', label: '¿Qué se hace para bajar el riesgo de incendio?', tipo: 'multi',
            opciones: ['Picadas perimetrales', 'Fajas cortafuegos', 'Picadas y caminos internos', 'Extracción de leña seca o muerta',
              'Pastoreo planificado para reducir el material combustible', 'Ninguna'] }
        ]
      },
      {
        titulo: 'Residuos y agroquímicos',
        campos: [
          { k: 'gestionEnvases', label: 'Gestión de envases de fitosanitarios y veterinarios', tipo: 'lista',
            opciones: ['Centro de acopio', 'Triple lavado y acopio', 'Quema', 'Entierro', 'No corresponde'] },
          { k: 'manejoEfluentes', label: 'Manejo de efluentes', tipo: 'lista',
            opciones: ['Con tratamiento', 'Sin tratamiento', 'No corresponde'],
            cuando: (d) => (d.actividad || []).includes('Terminación a corral'),
            hint: 'Los efluentes del engorde a corral son uno de los impactos prediales señalados por el informe del CONICET.' },
          { k: 'usoAgroquimicos', label: '¿Usa agroquímicos en pasturas?', tipo: 'sino' },
          { k: 'agroquimicosDetalle', label: 'Detalle del uso', tipo: 'texto', cuando: (d) => d.usoAgroquimicos === 'Sí' }
        ]
      },
      {
        titulo: 'Energía y huella',
        campos: [
          { k: 'energia', label: 'Fuentes de energía', tipo: 'multi',
            opciones: ['Red eléctrica', 'Solar', 'Generador', 'Ninguna'] },
          { k: 'calculoHuella', label: '¿Calculó la huella de carbono?', tipo: 'sino' },
          { k: 'huellaCarbono', label: 'Huella de carbono', tipo: 'numero', unidad: 'kg CO₂eq / kg de carne', fila: 2,
            cuando: (d) => d.calculoHuella === 'Sí' },
          { k: 'huellaHerramienta', label: 'Herramienta usada', tipo: 'texto', fila: 2, cuando: (d) => d.calculoHuella === 'Sí' },
          { k: 'obsAmbientales', label: 'Observaciones ambientales', tipo: 'textoLargo' }
        ]
      }
    ]
  },

  // ---------------------------------------------------------------- 9 -------
  {
    id: 'personas', titulo: 'Personas y gestión', tituloCorto: 'Personas', icono: 'ti-users',
    grupos: [
      {
        titulo: 'Trabajo',
        campos: [
          { k: 'trabajadoresPermanentes', label: 'Trabajadores permanentes', tipo: 'numero', unidad: 'personas', fila: 2 },
          { k: 'trabajadoresTemporarios', label: 'Trabajadores temporarios', tipo: 'numero', unidad: 'personas', fila: 2 },
          { k: 'trabajadoresRegistrados', label: 'Trabajadores registrados', tipo: 'lista',
            opciones: ['Todos', 'Algunos', 'Ninguno', 'Solo trabajo familiar'] },
          { k: 'seguridadHigiene', label: '¿Hay elementos de protección, botiquín y capacitación?', tipo: 'sino' },
          { k: 'vivienda', label: '¿La vivienda del personal está en condiciones?', tipo: 'sinoNc' }
        ]
      },
      {
        titulo: 'Gestión y asesoramiento',
        campos: [
          { k: 'asesoramiento', label: 'Asesoramiento técnico', tipo: 'lista', opciones: ['Permanente', 'Ocasional', 'No tiene'] },
          { k: 'gruposProgramas', label: 'Grupos o programas', tipo: 'multi', otro: true,
            opciones: ['CREA', 'Cambio Rural', 'Ovis 21', 'Cooperativa', 'Otro'] },
          { k: 'certificaciones', label: 'Certificaciones', tipo: 'multi', otro: true,
            opciones: ['EOV / Land to Market', 'Orgánica', 'Bienestar animal', 'Otra'] },
          { k: 'registrosEconomicos', label: '¿Lleva registros económicos?', tipo: 'sino' }
        ]
      },
      {
        titulo: 'Comunidad',
        campos: [
          { k: 'comunidades', label: 'Comunidades o usuarios tradicionales en el predio o linderos', tipo: 'lista',
            opciones: ['No hay', 'Sí, sin conflicto', 'Sí, con conflicto'],
            hint: 'Principio de personas y comunidad de la MACS. Relevante sobre todo en Salta.' }
        ]
      }
    ]
  },

  // --------------------------------------------------------------- 10 -------
  {
    id: 'propuesta', titulo: 'Propuesta de mejora', tituloCorto: 'Propuesta', icono: 'ti-bulb',
    grupos: [
      {
        titulo: 'Qué se propone y por qué',
        campos: [
          { k: 'descripcionMejora', label: 'Descripción técnica de la mejora', tipo: 'textoLargo', firma: true },
          { k: 'objetivosMejora', label: 'Objetivos específicos', tipo: 'textoLargo' },
          { k: 'problemaResuelve', label: 'Problema que resuelve', tipo: 'textoLargo' },
          { k: 'justificacion', label: 'Justificación técnica', tipo: 'textoLargo' },
          { k: 'plazoMeses', label: 'Plazo de ejecución', tipo: 'numero', unidad: 'meses', firma: true }
        ]
      },
      {
        titulo: 'Inversiones propuestas',
        campos: [
          { k: 'inversiones', label: 'Inversiones según el nomenclador', tipo: 'tablaDinamica', firma: true,
            etiquetaFila: 'inversión',
            hint: 'Hay que cargar al menos una inversión con su categoría y monto. Nomenclador provisorio, a validar con el CFI.',
            columnas: [
              { k: 'codN1', label: 'Categoría', tipo: 'lista', opciones: P.NOMENCLADOR.map((c) => `${c.n1} — ${c.label}`) },
              { k: 'codN2', label: 'Subcategoría', tipo: 'listaDependiente', depende: 'codN1', opcionesPor: subcategoriasDe },
              { k: 'detalle', label: 'Detalle', tipo: 'texto' },
              { k: 'monto', label: 'Monto (ARS)', tipo: 'numero' }
            ],
            totalColumna: 'monto', totalEtiqueta: 'Total de la inversión propuesta' }
        ]
      },
      {
        titulo: 'Materiales y cronograma',
        campos: [
          { k: 'materiales', label: 'Materiales', tipo: 'tablaDinamica', etiquetaFila: 'material',
            columnas: [
              { k: 'item', label: 'Ítem', tipo: 'texto' },
              { k: 'cantidad', label: 'Cantidad', tipo: 'numero' },
              { k: 'unidad', label: 'Unidad', tipo: 'lista', opciones: P.UNIDADES_MATERIAL },
              { k: 'obs', label: 'Observaciones', tipo: 'texto' }
            ] },
          { k: 'cronograma', label: 'Cronograma de ejecución', tipo: 'tablaDinamica', etiquetaFila: 'etapa',
            columnas: [
              { k: 'etapa', label: 'Etapa', tipo: 'texto' },
              { k: 'desde', label: 'Desde', tipo: 'fecha' },
              { k: 'hasta', label: 'Hasta', tipo: 'fecha' }
            ] }
        ]
      },
      {
        titulo: 'Presupuesto',
        campos: [
          { k: 'cuentaConPresupuesto', label: '¿Cuenta con presupuesto?', tipo: 'sino' },
          { k: 'presupuestoCarga', label: '¿Cómo lo carga?', tipo: 'lista',
            opciones: ['Adjuntar archivo', 'Ítem por ítem'], cuando: (d) => d.cuentaConPresupuesto === 'Sí' },
          { k: 'presupuestoArchivo', label: 'Archivo del presupuesto', tipo: 'archivo', acepta: 'imagen-pdf',
            cuando: (d) => d.presupuestoCarga === 'Adjuntar archivo' },
          { k: 'presupuestoDetallado', label: 'Presupuesto ítem por ítem', tipo: 'tablaDinamica', etiquetaFila: 'ítem',
            cuando: (d) => d.presupuestoCarga === 'Ítem por ítem',
            columnas: [
              { k: 'item', label: 'Ítem', tipo: 'texto' },
              { k: 'cantidad', label: 'Cantidad', tipo: 'numero' },
              { k: 'unidad', label: 'Unidad', tipo: 'lista', opciones: P.UNIDADES_MATERIAL },
              { k: 'precioUnitario', label: 'Precio unitario (ARS)', tipo: 'numero' }
            ],
            totalProducto: ['cantidad', 'precioUnitario'], totalEtiqueta: 'Total del presupuesto' }
        ]
      },
      {
        titulo: 'Financiamiento',
        campos: [
          { k: 'aporteProductor', label: 'Aporte del productor', tipo: 'numero', unidad: '%', fila: 2 },
          { k: 'financiamientoSolicitado', label: 'Financiamiento solicitado', tipo: 'numero', unidad: '%', fila: 2 }
        ]
      }
    ]
  },

  // --------------------------------------------------------------- 11 -------
  {
    id: 'impacto', titulo: 'Impacto', tituloCorto: 'Impacto', icono: 'ti-chart-line',
    grupos: [
      {
        titulo: 'Indicadores',
        campos: [
          { k: 'indicadores', label: 'Indicadores de impacto', tipo: 'indicadores', firma: true,
            hint: 'Hay que cargar al menos un indicador con la situación actual o la proyectada. Son los que después se comparan en cada visita de seguimiento.' }
        ]
      },
      {
        titulo: 'Impacto esperado',
        campos: [
          { k: 'impactoProductivo', label: 'Impacto productivo', tipo: 'textoLargo' },
          { k: 'impactoEconomico', label: 'Impacto económico', tipo: 'textoLargo' },
          { k: 'impactoAmbiental', label: 'Impacto ambiental', tipo: 'textoLargo' },
          { k: 'impactoSocial', label: 'Impacto social', tipo: 'textoLargo' }
        ]
      }
    ]
  },

  // --------------------------------------------------------------- 12 -------
  {
    id: 'seguimiento', titulo: 'Seguimiento', tituloCorto: 'Seguim.', icono: 'ti-checklist',
    especial: 'seguimiento',
    grupos: [
      {
        titulo: 'Plan de seguimiento',
        campos: [
          { k: 'tipoSeguimiento', label: 'Tipo de seguimiento', tipo: 'lista', otro: true,
            opciones: ['Visita a campo', 'Auditoría documental', 'Monitoreo remoto', 'Mixto (campo y remoto)', 'Otro'] },
          { k: 'cantidadVisitas', label: 'Cantidad de visitas', tipo: 'numero', unidad: 'visitas', firma: true,
            cuando: (d) => d.tipoSeguimiento === 'Visita a campo' || d.tipoSeguimiento === 'Mixto (campo y remoto)' },
          { k: 'fechaEstimadaSeguimiento', label: 'Fecha estimada de inicio', tipo: 'fecha', fila: 2 },
          { k: 'responsableSeguimiento', label: 'Responsable técnico', tipo: 'texto', fila: 2 },
          { k: 'recursosSeguimiento', label: 'Recursos necesarios', tipo: 'textoLargo' },
          { k: 'metodosControl', label: 'Métodos de control', tipo: 'multi', otro: true,
            opciones: ['Visita técnica', 'Monitoreo de sitios de suelo y vegetación', 'Registros de pastoreo',
              'Pesadas', 'Tacto o ecografía', 'Análisis de suelo y agua', 'Otro'] },
          { k: 'periodicidad', label: 'Periodicidad', tipo: 'lista', otro: true,
            opciones: ['Mensual', 'Trimestral', 'Semestral', 'Por campaña', 'Anual', 'Otra'] },
          { k: 'criteriosExito', label: 'Criterios de éxito', tipo: 'textoLargo' }
        ]
      },
      {
        titulo: 'Monitoreo regenerativo',
        cuando: esRegenerativo,
        campos: [
          { k: 'notaEovSeguimiento', tipo: 'nota',
            label: 'Con el módulo regenerativo activo, cada visita anual registra los indicadores de corto plazo de cada sitio, y los sitios fijos se vuelven a medir cada 5 años (infiltración, carbono y biodiversidad).' },
          { k: 'frecuenciaMonitoreoEov', label: 'Frecuencia del monitoreo de corto plazo', tipo: 'lista',
            opciones: ['Anual', 'Dos veces por año', 'Otra'], otro: true }
        ]
      }
    ]
  },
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
    mensaje: (d) => `Las sales totales (${d.salesTotales} g/L) superan el máximo de tolerancia de ${P.UMBRALES_AGUA.salesTotales.limite} g/L (INTA, adaptado del NRC 2016). Se toleran valores mayores solo si predomina el cloruro de sodio y no hay exceso de sulfatos ni magnesio.` },

  // --- monte nativo (Ley 26.331 / MBGI) ---
  // Las reglas de monte solo corren si el predio DECLARÓ monte nativo: si no,
  // la solapa está oculta y un dato viejo que quedó ahí no tiene que frenar
  // la firma de un diagnóstico que ya no habla de monte.
  { nivel: 'error',
    cuando: (d) => {
      if (d.monteNativo !== 'Sí') return false;
      const suma = CATEGORIAS_OTBN.reduce((acc, c) => acc + n((d.otbn || {})[c]), 0);
      return suma > 0 && n(d.superficieTotal) > 0 && suma > n(d.superficieTotal) * 1.001;
    },
    mensaje: 'La suma de las categorías del OTBN supera la superficie total del establecimiento.' },

  { nivel: 'aviso',
    cuando: (d) => d.monteNativo === 'Sí' && d.desmonte5 === 'Sí, sin autorización',
    mensaje: 'Se declaró desmonte sin autorización en los últimos 5 años. Queda destacado en el PDF y en la Conformidad Técnica.',
    destacar: true },

  { nivel: 'aviso',
    cuando: (d) => d.monteNativo === 'Sí' && d.planManejo === 'No tiene',
    mensaje: 'El predio tiene monte nativo y no cuenta con plan de manejo aprobado (Ley 26.331 / MBGI).' },

  // Único umbral de la norma nacional (Resolución Conjunta 2/2022).
  { nivel: 'aviso',
    cuando: (d) => d.monteNativo === 'Sí' && d.rolado === 'Sí' && n(d.coberturaArbustiva) > 0
      && n(d.coberturaArbustiva) < P.REFERENCIAS_MBGI_NACIONAL.coberturaArbustivaMinPct,
    mensaje: (d) => `La cobertura arbustiva remanente (${d.coberturaArbustiva} %) está por debajo del ${P.REFERENCIAS_MBGI_NACIONAL.coberturaArbustivaMinPct} % que exige la Resolución Conjunta 2/2022 por hectárea de bosque nativo intervenida.`,
    destacar: true },

  { nivel: 'aviso',
    cuando: (d) => {
      if (d.monteNativo !== 'Sí') return false;
      const chaco = String(d.ecorregion || '').startsWith('Chaco');
      return chaco && n(d.coberturaCopas) > 0 && n(d.coberturaCopas) < P.REFERENCIAS_MBGI.coberturaCopasChaquenaPct;
    },
    mensaje: (d) => `La cobertura de copas declarada (${d.coberturaCopas} %) está por debajo de ${P.REFERENCIAS_MBGI.coberturaCopasChaquenaPct} % o ${P.REFERENCIAS_MBGI.arbolesPorHaChaquena} árboles/ha. Esa referencia sale de la propuesta de Salta ante el CFA, no de la norma nacional, que deja el umbral librado a cada provincia.` },

  { nivel: 'aviso',
    cuando: (d) => {
      const pct = Number(pctReserva(d)) || 0;
      return d.monteNativo === 'Sí' && n(d.areaReserva) > 0 && pct < P.REFERENCIAS_MBGI.reservaForestalPct;
    },
    mensaje: (d) => `La reserva sin ganado es el ${pctReserva(d)} % de la superficie total. La norma nacional usa el ${P.REFERENCIAS_MBGI_NACIONAL.conservacionBiodiversidadPct} % como umbral por debajo del cual hay que conservar más cobertura arbustiva.` },

  { nivel: 'aviso',
    cuando: (d) => d.monteNativo === 'Sí' && (Number(pctBancoForrajero(d)) || 0) > P.REFERENCIAS_MBGI.bancoForrajeroPctAmarillo,
    mensaje: (d) => `El banco forrajero ocupa el ${pctBancoForrajero(d)} % del área amarilla, por encima del ${P.REFERENCIAS_MBGI.bancoForrajeroPctAmarillo} % de la propuesta de Salta ante el CFA. La norma nacional no fija este límite.` },

  { nivel: 'aviso',
    cuando: (d) => n(d.superficieTotal) > P.REFERENCIAS_MBGI.declaracionJuradaHastaHa && d.monteNativo === 'Sí',
    mensaje: `Por encima de ${P.REFERENCIAS_MBGI.declaracionJuradaHastaHa} ha, la propuesta de Salta ante el CFA pide estudio de impacto ambiental y social en vez de declaración jurada. No está en la norma nacional: confirmar qué rige en la provincia.` },

  // --- bienestar animal y sanidad ---
  { nivel: 'aviso',
    cuando: (d) => d.vacunacionSenasa === 'No',
    mensaje: 'Las vacunaciones obligatorias del SENASA no están al día.',
    destacar: true },

  { nivel: 'aviso',
    cuando: (d) => d.castracionDescorne === 'Sin analgesia',
    mensaje: 'Se declara castración o descorne sin analgesia. Es uno de los puntos del principio de bienestar animal de la MACS.' },

  { nivel: 'aviso',
    cuando: (d) => d.gestionEnvases === 'Quema' || d.gestionEnvases === 'Entierro',
    mensaje: 'Los envases de fitosanitarios y veterinarios se queman o entierran, en vez de ir a un centro de acopio.' },

  { nivel: 'aviso',
    cuando: (d) => d.trabajadoresRegistrados === 'Ninguno',
    mensaje: 'Se declara que ningún trabajador está registrado.',
    destacar: true },

  { nivel: 'aviso',
    cuando: (d) => (d.prevencionIncendios || []).includes('Ninguna') && d.prevencionIncendios.length > 1,
    mensaje: 'En prevención de incendios se marcó "Ninguna" junto con otras medidas. Revisá el dato.' },

  { nivel: 'aviso',
    cuando: (d) => n(d.arsenico) > P.UMBRALES_AGUA.arsenico.limite,
    mensaje: (d) => `El arsénico (${d.arsenico} mg/L) supera la concentración máxima de ${P.UMBRALES_AGUA.arsenico.limite} mg/L para bovinos (INTA). El arsénico se acumula en el organismo y provoca intoxicación crónica.` }
];

module.exports = {
  SOLAPAS, REGLAS,
  MESES, CATEGORIAS_RODEO, TIPOS_VEGETACION, CATEGORIAS_OTBN, TEXTURAS_SUELO, ESCALA_5,
  evTotales, cargaAnimal, cabezasTotales, haceCria, esRegenerativo, pctReserva, pctBancoForrajero,
  subcategoriasDe
};
