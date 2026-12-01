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

// --- Equivalente Vaca (EV) por categoría  [A CONFIRMAR] --------------------
// Un EV = una vaca de 400 kg que gesta y cría un ternero hasta el destete.
// Los coeficientes de abajo son los de uso corriente en bibliografía de INTA,
// puestos como valor de arranque. El área técnica tiene que fijar la tabla
// definitiva (puede variar por ecorregión y por peso promedio del rodeo).
const EQUIVALENCIAS_EV = {
  'Vacas': 1.00,
  'Vaquillonas': 0.75,
  'Toros': 1.20,
  'Terneros/as': 0.40,
  'Novillitos': 0.70,
  'Novillos': 1.00,
  'Vacas de refugo': 0.90
};
const EV_A_CONFIRMAR = true;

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

// --- Calidad de agua para bovinos de carne  [A CONFIRMAR] ------------------
// Umbrales de arranque tomados del uso corriente en bibliografía de INTA.
// Falta que el área técnica fije la fuente oficial que se adopta.
const UMBRALES_AGUA = {
  salesTotales: { unidad: 'g/L', bueno: 3, limite: 7 },
  sulfatos: { unidad: 'mg/L', bueno: 500, limite: 1500 },
  arsenico: { unidad: 'mg/L', bueno: 0.1, limite: 0.2 }
};

// --- Monte nativo: referencias MBGI  [A CONFIRMAR] -------------------------
// Vienen de la propuesta de Salta ante el CFA; hay que confirmar qué está
// vigente en Salta y en Córdoba.
const REFERENCIAS_MBGI = {
  reservaForestalPct: 10,            // 20% con pendientes > 7%
  reservaForestalPctPendiente: 20,
  bancoForrajeroPctAmarillo: 10,
  coberturaCopasChaquenaPct: 30,     // o 140 árboles/ha
  arbolesPorHaChaquena: 140,
  clausuraPct: 10,
  moduloMaximoHa: 1000,
  declaracionJuradaHastaHa: 300      // por encima: EIAS
};

// --- Índice de Salud del Pastizal (EOV)  [A CONFIRMAR] ---------------------
// La escala oficial del protocolo de Savory / Ovis 21 no se consiguió. Hasta
// tenerla, el módulo regenerativo usa una valoración propia simplificada de
// 1 a 5 por indicador. Si se consigue el manual, se reemplaza acá.
const ESCALA_ISP = { tipo: 'simplificada_1_5', min: 1, max: 5 };
const ISP_A_CONFIRMAR = true;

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
    { n2: 'G02', label: 'Línea de base EOV / monitoreo regenerativo' },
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
  { indicador: 'Índice de salud del pastizal (puntos, EOV)', unidad: 'puntos' },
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

module.exports = {
  PROVINCIAS, ECORREGIONES,
  EQUIVALENCIAS_EV, EV_A_CONFIRMAR, CARGA_REFERENCIA,
  UMBRALES_AGUA, REFERENCIAS_MBGI, ESCALA_ISP, ISP_A_CONFIRMAR,
  NOMENCLADOR, INDICADORES_BASE, UNIDADES_INDICADOR, UNIDADES_MATERIAL
};
