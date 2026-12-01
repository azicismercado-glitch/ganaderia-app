// Etapas del circuito de firmas. Los campos del formulario NO viven acá:
// están en /form/definicion.js (un solo lugar).
const STAGES = ['borrador', 'firmado_tecnico', 'firmado_provincia', 'firmado_cfi'];
const STAGE_LABELS = {
  borrador: 'Borrador',
  firmado_tecnico: 'Firmado por técnico',
  firmado_provincia: 'Firmado por provincia',
  firmado_cfi: 'Validado por CFI'
};
const STAGE_ROLE = ['tecnico', 'provincia', 'cfi'];
const SIGNATURE_LABELS = { tecnico: 'Técnico de campo', provincia: 'Responsable provincial', cfi: 'Técnico CFI' };

const stageIndex = (s) => STAGES.indexOf(s);
const normalizeCuit = (v) => String(v || '').replace(/\D/g, '');

module.exports = { STAGES, STAGE_LABELS, STAGE_ROLE, SIGNATURE_LABELS, stageIndex, normalizeCuit };
