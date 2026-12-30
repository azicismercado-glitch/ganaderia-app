// ============================================================================
// PARÁMETROS TÉCNICOS — todo lo que define el área técnica del CFI.
// ============================================================================
// Este archivo junta en un solo lugar las tablas, umbrales y listados que
// todavía están a confirmar (ver "Decisiones abiertas" del encargo). Cambiar
// un valor acá alcanza: no hay que tocar el formulario, el PDF ni la planilla.
//
// Cada bloque marcado con  [A CONFIRMAR]  tiene un valor provisorio puesto
// para poder trabajar, NO un valor validado.
// ============================================================================

// --- Provincias (alcance nacional, se arranca por Córdoba y Salta) ----------
const PROVINCIAS = [
  'Córdoba', 'Salta', 'Santiago del Estero', 'Chaco', 'Formosa', 'Tucumán',
  'Catamarca', 'La Pampa', 'San Luis', 'Buenos Aires', 'Santa Fe',
  'Entre Ríos', 'Corrientes', 'Otra'
];

const ECORREGIONES = [
  'Chaco seco', 'Chaco semiárido', 'Chaco húmedo', 'Espinal', 'Yungas',
  'Monte', 'Pampa', 'Otra'
];

// --- Equivalente Vaca (EV) por categoría --------------------------------
// Fuente: "Equivalencias ganaderas" (Sitio Argentino de Producción Animal),
// que reúne las tablas de Cocimano, Lange y Menvielle (1975) y los valores
// simplificados que se usan en la EEA INTA Balcarce. De esta última lista
// salen los coeficientes de abajo, salvo donde se aclara.
//
// 1 EV = requerimiento anual de una vaca de 400 kg que gesta y cría un
// ternero hasta el destete, INCLUIDO el forraje que come el ternero. Por eso
// el ternero al pie vale 0: ya está contado en la vaca.
//
// Las tablas completas dan el EV por peso y ganancia diaria; esto es la
// simplificación por categoría, suficiente para un diagnóstico.
const EQUIVALENCIAS_EV = {
  'Vacas': 1.00,
  'Vaquillonas': 0.75,             // la fuente da 0,7 (1 a 2 años) y 0,8 (más de 2): punto medio
  'Toros': 1.30,
  'Terneros/as al pie': 0,         // incluido en la vaca
  'Terneros/as': 0.60,             // desde el destete hasta 1 año
  'Novillitos': 0.70,              // de 1 a 2 años
  'Novillos': 0.80,                // más de 2 años o de 300 kg
  'Novillos en terminación': 1.00, // engorde, desde los 400 kg
  'Vacas de refugo': 0.90          // [A CONFIRMAR] el ejemplo de la fuente usa 1,0
};
const EV_A_CONFIRMAR = false;

// --- Carga animal de referencia por ecorregión (EV/ha)  [A CONFIRMAR] ------
// Se usa solo para ADVERTIR (nunca para bloquear la firma) cuando la carga
// declarada queda muy por encima de lo razonable para la zona.
const CARGA_REFERENCIA = {
  'Chaco seco': { baja: 0.08, alta: 0.35 },
  'Chaco semiárido': { baja: 0.10, alta: 0.40 },
  'Chaco húmedo': { baja: 0.20, alta: 0.70 },
  'Espinal': { baja: 0.25, alta: 0.80 },
  'Yungas': { baja: 0.20, alta: 0.70 },
  'Monte': { baja: 0.04, alta: 0.20 },
  'Pampa': { baja: 0.40, alta: 1.20 }
};

// --- Calidad de agua de bebida para bovinos de carne ---------------------
// Fuente: INTA, A. Juárez Sequeira, "Calidad de agua para ganado", tabla
// adaptada del NRC (2016): sales totales < 6 g/L, sulfatos 1 a 2,5 g/L,
// cloruros 2,5 a 4 g/L, conductividad < 10 mS/cm. Arsénico: concentración
// máxima 0,2 a 0,3 mg/L (misma fuente).
//
// Matiz importante (INTA San Luis, R. Sager): se toleran hasta 7-11 g/L de
// sales totales si predomina el cloruro de sodio, no hay exceso de sulfatos
// ni magnesio y los animales están sobre pasturas verdes. Entre 2 y 4 g/L se
// las llama "aguas engordadoras" y no requieren suplementación mineral.
const UMBRALES_AGUA = {
  salesTotales: { unidad: 'g/L', bueno: 4, limite: 6 },
  sulfatos: { unidad: 'mg/L', bueno: 1000, limite: 2500 },
  arsenico: { unidad: 'mg/L', bueno: 0.1, limite: 0.2 }
};

// --- Monte nativo: MBGI --------------------------------------------------
// VERIFICADO contra la Resolución Conjunta 2/2022, Anexo I "Principios y
// Lineamientos Nacionales para el Manejo de Bosques con Ganadería Integrada".
// Ese anexo fija UN SOLO valor numérico:
//
//   "...asegurando la permanencia de un mínimo de 30% de la cobertura
//    arbustiva por hectárea de bosque nativo intervenida"
//
// y lo condiciona: ese porcentaje debe aumentarse cuando la superficie
// destinada a conservación de la biodiversidad sea inferior al 10%, o cuando
// la cobertura arbórea no alcance un umbral "que deberá definirse
// regionalmente".
//
// El anexo cierra diciendo que "umbrales de intervención... deberán
// desarrollarse en mayor detalle a escala provincial". Es decir: la norma
// nacional NO fija cobertura de copas, árboles por hectárea, tamaño de
// módulos ni superficie para exigir estudio de impacto ambiental.
const REFERENCIAS_MBGI_NACIONAL = {
  coberturaArbustivaMinPct: 30,   // verificado
  conservacionBiodiversidadPct: 10 // verificado, como condición que agrava el anterior
};

// NO verificado: sale de la PROPUESTA de Salta ante la Comisión de
// Ordenamiento Territorial del CFA, que es una propuesta provincial, no la
// norma nacional ni necesariamente lo vigente hoy en Salta o en Córdoba.
const REFERENCIAS_MBGI = {
  reservaForestalPct: 10,
  reservaForestalPctPendiente: 20,
  bancoForrajeroPctAmarillo: 10,
  coberturaCopasChaquenaPct: 30,
  arbolesPorHaChaquena: 140,
  clausuraPct: 10,
  moduloMaximoHa: 1000,
  declaracionJuradaHastaHa: 300
};

// --- Índice de Salud Ecológica (ISE) ------------------------------------
// VERIFICADO. Escala del estándar GRASS 6.0 (Grassland Regeneration and
// Sustainability Standard), Borelli et al. 2025, editado por Ovis 21, Escuela
// de Regeneración y RUUTS. Es la que adoptó la Secretaría de Desarrollo
// Sostenible de Córdoba en su "Diagnóstico Ambiental — Manejo de Bosque con
// Ganadería Regenerativa" (v3, 12/04/2025).
//
// Cada indicador se califica de 1 (mejor condición) a 3 o a 5 (peor), según
// el indicador, y cada nivel vale un puntaje fijo. El relevamiento se hace en
// estaciones de monitoreo que cubran la diversidad de ambientes del campo
// (Córdoba usa 10).
const ISE_INDICADORES = [
  { k: 'iseCanopeo', label: 'Abundancia del canopeo vivo', puntos: [10, 5, 0, -5, -10], ciclo: 'energia' },
  { k: 'iseOrganismos', label: 'Organismos vivos y microfauna', puntos: [10, 5, 0, -5, -10], ciclo: 'mineral' },
  { k: 'iseGf1', label: 'GF1 — Pastos perennes de verano', puntos: [10, 5, 0, -5, -10], ciclo: 'comunidades' },
  { k: 'iseGf2', label: 'GF2 — Pastos perennes de invierno', puntos: [10, 5, 0, -5, -10], ciclo: 'comunidades' },
  { k: 'iseGf3', label: 'GF3 — Hierbas y leguminosas', puntos: [10, 5, 0, -5, -10], ciclo: 'comunidades' },
  { k: 'iseGf4', label: 'GF4 — Árboles y arbustos', puntos: [10, 5, 0, -5, -10], ciclo: 'comunidades' },
  { k: 'iseDeseables', label: 'Especies raras contextualmente deseables', puntos: [10, 5, 0], ciclo: 'comunidades' },
  { k: 'iseIndeseables', label: 'Especies contextualmente indeseables', puntos: [0, -5, -10], ciclo: 'comunidades' },
  { k: 'iseMantillo', label: 'Mantillo (cobertura)', puntos: [10, 5, 0], ciclo: 'agua' },
  { k: 'iseIncorpMantillo', label: 'Incorporación del mantillo', puntos: [10, 5, 0], ciclo: 'mineral' },
  { k: 'iseBostas', label: 'Descomposición de bostas', puntos: [10, 5, 0], ciclo: 'mineral' },
  { k: 'iseSueloDesnudo', label: 'Suelo desnudo', puntos: [20, 10, 0, -10, -20], ciclo: 'agua' },
  { k: 'iseEncostramiento', label: 'Encostramiento', puntos: [0, -5, -10], ciclo: 'agua' },
  { k: 'iseErosionEolica', label: 'Erosión eólica', puntos: [0, -10, -20], ciclo: 'agua' },
  { k: 'iseErosionHidrica', label: 'Erosión hídrica', puntos: [0, -10, -20], ciclo: 'agua' }
];
// La estructura entra sólo en el ISE 2, que es el que Córdoba usa para el
// tablero de control.
const ISE_ESTRUCTURA = { k: 'iseEstructura', label: 'Estructura', puntos: [20, 10, 0, -10, -20], ciclo: 'agua' };

// Tramos de lectura del índice, textuales del documento de Córdoba.
const ISE_INTERPRETACION = [
  { masDe: 60, etiqueta: 'Campo regenerado', texto: 'Procesos ecosistémicos muy cerca del potencial de la ecorregión. Continuar o mejorar el manejo actual.' },
  { desde: 30, etiqueta: 'Leve a moderadamente por debajo', texto: 'Los procesos ecosistémicos están leve a moderadamente por debajo del potencial de la ecorregión. Puede mejorar con manejo adecuado.' },
  { desde: 0, etiqueta: 'Moderadamente alejado', texto: 'Los procesos ecosistémicos están moderadamente alejados del potencial de la ecorregión. Se observa importante potencial de mejora.' },
  { desde: -30, etiqueta: 'Campo en degradación', texto: 'Procesos ecosistémicos severamente alejados del potencial de la ecorregión. Se requieren cambios urgentes en el manejo.' },
  { desde: -Infinity, etiqueta: 'Campo en degradación severa', texto: 'Procesos ecosistémicos totalmente alejados del potencial de la ecorregión. Se requieren cambios urgentes en el manejo.' }
];

// Amplitud de cada ciclo ecosistémico, para poder normalizar los subíndices.
const ISE_CICLOS = {
  agua: { label: 'Ciclo del agua', max: 50, min: -90 },
  mineral: { label: 'Ciclo mineral', max: 80, min: -50 },
  energia: { label: 'Flujo de energía', max: 10, min: -10 },
  comunidades: { label: 'Dinámica de comunidades', max: 40, min: -40 }
};

const PATRON_USO = ['Sobrepastoreo (SP)', 'Sobredescanso (SD)', 'Descanso parcial (DP)', 'Pastoreo planificado (PP)'];
const INTENSIDAD_USO = ['Nulo', 'Leve', 'Moderado', 'Intenso'];

// Opciones de un indicador: "1 · +10", "3 · 0", "5 · -10".
function opcionesISE(ind) {
  return ind.puntos.map((pt, i) => `${i + 1} · ${pt > 0 ? '+' : ''}${pt}`);
}
// Puntaje de una opción elegida.
function puntajeISE(valor) {
  const m = /·\s*([+-]?\d+)/.exec(String(valor || ''));
  return m ? Number(m[1]) : null;
}

// --- Nomenclador de inversiones ganaderas  [A CONFIRMAR] -------------------
const NOMENCLADOR = [
  { n1: 'A', label: 'Agua para el ganado', items: [
    { n2: 'A01', label: 'Perforación de pozo nuevo' },
    { n2: 'A02', label: 'Readecuación de pozo existente' },
    { n2: 'A03', label: 'Represa / tajamar' },
    { n2: 'A04', label: 'Equipo de bombeo (eléctrico o a combustible)' },
    { n2: 'A05', label: 'Bombeo solar fotovoltaico' },
    { n2: 'A06', label: 'Red de cañerías de distribución' },
    { n2: 'A07', label: 'Tanques y reservas de agua' },
    { n2: 'A08', label: 'Bebederos' }
  ] },
  { n1: 'B', label: 'Apotreramiento y alambrados', items: [
    { n2: 'B01', label: 'Alambrado perimetral' },
    { n2: 'B02', label: 'Alambrado interno convencional' },
    { n2: 'B03', label: 'Alambrado eléctrico' },
    { n2: 'B04', label: 'Boyeros y energizadores solares' },
    { n2: 'B05', label: 'Callejones y mangas de arreo' }
  ] },
  { n1: 'C', label: 'Recursos forrajeros', items: [
    { n2: 'C01', label: 'Implantación de pasturas perennes' },
    { n2: 'C02', label: 'Mejoramiento de pastizal natural' },
    { n2: 'C03', label: 'Banco forrajero' },
    { n2: 'C04', label: 'Verdeos anuales' },
    { n2: 'C05', label: 'Reservas forrajeras (silo, rollos)' },
    { n2: 'C06', label: 'Maquinaria para reservas' }
  ] },
  { n1: 'D', label: 'Manejo de monte (MBGI)', items: [
    { n2: 'D01', label: 'Rolado selectivo de baja intensidad' },
    { n2: 'D02', label: 'Control selectivo de arbustivas' },
    { n2: 'D03', label: 'Enriquecimiento con especies nativas' },
    { n2: 'D04', label: 'Clausuras para recuperación' },
    { n2: 'D05', label: 'Plan de manejo y ordenamiento predial' },
    { n2: 'D06', label: 'Picadas cortafuego y prevención de incendios' }
  ] },
  { n1: 'E', label: 'Instalaciones de manejo y bienestar', items: [
    { n2: 'E01', label: 'Manga y cepo' },
    { n2: 'E02', label: 'Corrales de encierre y apartado' },
    { n2: 'E03', label: 'Balanza' },
    { n2: 'E04', label: 'Cargadero' },
    { n2: 'E05', label: 'Sombra artificial / media sombra' },
    { n2: 'E06', label: 'Instalaciones para destete' }
  ] },
  { n1: 'F', label: 'Genética y sanidad', items: [
    { n2: 'F01', label: 'Compra de toros' },
    { n2: 'F02', label: 'Compra de vaquillonas de reposición' },
    { n2: 'F03', label: 'Inseminación artificial y equipamiento' },
    { n2: 'F04', label: 'Plan sanitario y botiquín' }
  ] },
  { n1: 'G', label: 'Monitoreo y gestión', items: [
    { n2: 'G01', label: 'Línea de base de suelo y vegetación' },
    { n2: 'G02', label: 'Línea de base de monitoreo regenerativo (GRASS 6.0 / EOV)' },
    { n2: 'G03', label: 'Análisis de suelo y agua' },
    { n2: 'G04', label: 'Software de registros y gestión del rodeo' },
    { n2: 'G05', label: 'Identificación y trazabilidad' }
  ] },
  { n1: 'H', label: 'Energía', items: [
    { n2: 'H01', label: 'Solar fotovoltaica para el establecimiento' },
    { n2: 'H02', label: 'Eficiencia en bombeo' },
    { n2: 'H03', label: 'Conexión o refuerzo de red eléctrica' }
  ] },
  { n1: 'I', label: 'Estudios y servicios técnicos', items: [
    { n2: 'I01', label: 'Plan de ordenamiento predial' },
    { n2: 'I02', label: 'Plan de manejo Ley 26.331 / MBGI' },
    { n2: 'I03', label: 'Asesoramiento técnico y dirección' },
    { n2: 'I04', label: 'Capacitación del personal' },
    { n2: 'I05', label: 'Estudio de impacto ambiental y social' }
  ] }
];

// --- Indicadores de impacto (orden alfabético, "Otro" al final) -------------
const INDICADORES_BASE = [
  { indicador: 'Aguadas en el establecimiento (n°)', unidad: 'n°' },
  { indicador: 'Carbono orgánico del suelo (%)', unidad: '%' },
  { indicador: 'Carga animal (EV/ha)', unidad: 'EV/ha' },
  { indicador: 'Cobertura de copas en monte (%)', unidad: '%' },
  { indicador: 'Días de descanso promedio (días)', unidad: 'días' },
  { indicador: 'Distancia máxima a una aguada (m)', unidad: 'm' },
  { indicador: 'Índice de Salud Ecológica (ISE 2, GRASS 6.0)', unidad: 'puntos' },
  { indicador: 'Mortandad (%)', unidad: '%' },
  { indicador: 'Porcentaje de destete (%)', unidad: '%' },
  { indicador: 'Porcentaje de preñez (%)', unidad: '%' },
  { indicador: 'Potreros (n°)', unidad: 'n°' },
  { indicador: 'Producción de carne (kg/ha/año)', unidad: 'kg/ha/año' },
  { indicador: 'Suelo desnudo (%)', unidad: '%' },
  { indicador: 'Superficie bajo pastoreo planificado (ha)', unidad: 'ha' },
  { indicador: 'Tasa de infiltración (mm/h)', unidad: 'mm/h' },
  { indicador: 'Otro', unidad: '' }
];

const UNIDADES_INDICADOR = ['ha', 'EV/ha', 'cabezas', 'n°', '%', 'kg', 'kg/ha', 'kg/ha/año', 'mm/h', 'días', 'm', 'puntos', '$', 'USD'];
const UNIDADES_MATERIAL = ['un.', 'kg', 'l', 'hs', 'm', 'm²', 'm³', 'bolsa', 'rollo', 'global'];

// --- Umbrales por provincia ----------------------------------------------
// Semáforo productivo. Fuente de Córdoba: "Diagnóstico Ambiental — Manejo de
// Bosque con Ganadería Regenerativa", Secretaría de Desarrollo Sostenible de
// Córdoba (v3, 12/04/2025), hoja "Evaluación semáforo".
//
// Valen solo para la provincia que los fija: para sumar otra, agregar su
// entrada. "verde" y "rojo" son los cortes; lo que queda en el medio, con los
// cortes incluidos, es amarillo. mejor: 'alto' = más es mejor.
const UMBRALES_PROVINCIA = {
  'Córdoba': {
    pctPrenez: { mejor: 'alto', verde: 85, rojo: 65, unidad: '%' },
    pctDestete: { mejor: 'alto', verde: 80, rojo: 65, unidad: '%' },
    pesoDestete: { mejor: 'alto', verde: 160, rojo: 130, unidad: 'kg' },
    pctMortandad: { mejor: 'bajo', verde: 5, rojo: 10, unidad: '%' },
    ise2: { mejor: 'alto', verde: 30, rojo: 0, unidad: 'puntos' },
    // Servicio estacionado: hasta 3 meses verde, de 4 a 6 amarillo. La
    // planilla no dice nada de 7 o más, así que ahí no se pone color.
    mesesServicio: { verdeHasta: 3, amarilloHasta: 6 }
  }
};

module.exports = {
  PROVINCIAS, ECORREGIONES, UMBRALES_PROVINCIA,
  EQUIVALENCIAS_EV, EV_A_CONFIRMAR, CARGA_REFERENCIA,
  UMBRALES_AGUA, REFERENCIAS_MBGI, REFERENCIAS_MBGI_NACIONAL,
  ISE_INDICADORES, ISE_ESTRUCTURA, ISE_INTERPRETACION, ISE_CICLOS,
  PATRON_USO, INTENSIDAD_USO, opcionesISE, puntajeISE,
  NOMENCLADOR, INDICADORES_BASE, UNIDADES_INDICADOR, UNIDADES_MATERIAL
};
