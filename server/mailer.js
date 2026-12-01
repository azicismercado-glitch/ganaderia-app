// Avisos del circuito de firmas. Cada correo queda guardado en la tabla
// "emails" (bandeja persistida) y, si hay SMTP configurado, se envía además
// de verdad.
//
// A diferencia de la app de riego, los destinatarios NO están escritos en el
// código: salen de la tabla users según la provincia del diagnóstico, y si no
// hay nadie cargado se usan las variables MAIL_TECNICO / MAIL_PROVINCIA /
// MAIL_CFI del .env como respaldo.
const nodemailer = require('nodemailer');
const db = require('./db');

const SIGLA = 'DGS'; // Diagnóstico de Ganadería Sostenible
const RESPALDO = {
  tecnico: { nombre: 'Técnico de campo', email: process.env.MAIL_TECNICO || '' },
  provincia: { nombre: 'Responsable provincial', email: process.env.MAIL_PROVINCIA || '' },
  cfi: { nombre: 'Técnico CFI', email: process.env.MAIL_CFI || '' }
};

let transporter = null;
const smtpConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
function getTransporter() {
  if (!smtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
  }
  return transporter;
}

// Busca a quién le toca el aviso: el usuario con ese rol en la provincia del
// diagnóstico (para CFI, sin provincia). Si no hay nadie, usa el respaldo.
async function destinatario(rol, provincia) {
  const sql = rol === 'cfi'
    ? `SELECT nombre, email FROM users WHERE role = 'cfi' AND email <> '' ORDER BY id LIMIT 1`
    : `SELECT nombre, email FROM users WHERE role = $1 AND provincia = $2 AND email <> '' ORDER BY id LIMIT 1`;
  const params = rol === 'cfi' ? [] : [rol, provincia || ''];
  const { rows } = await db.query(sql, params);
  if (rows[0]) return rows[0];
  const r = RESPALDO[rol];
  if (!r || !r.email) return null;
  return { nombre: r.nombre, email: r.email };
}

async function provinciaDelDiagnostico(diagnosticoId) {
  const { rows } = await db.query(
    `SELECT u.provincia FROM diagnosticos d LEFT JOIN users u ON u.id = d.created_by WHERE d.id = $1`,
    [diagnosticoId]
  );
  return rows[0] ? rows[0].provincia : null;
}

async function sendMail({ diagnosticoId, rol, provincia, subject, body, attachments }) {
  const dest = await destinatario(rol, provincia);
  if (!dest) {
    console.warn(`[mailer] No hay destinatario cargado para el rol "${rol}" (provincia: ${provincia || 's/d'}). El aviso no se guarda.`);
    return null;
  }

  let status = 'logged';
  let error = null;
  const t = getTransporter();
  if (t) {
    try {
      await t.sendMail({
        from: process.env.SMTP_FROM || 'no-reply@example.org',
        to: `${dest.nombre} <${dest.email}>`,
        subject, text: body, attachments
      });
      status = 'sent';
    } catch (e) {
      status = 'failed';
      error = e.message;
      console.error('[mailer] Error enviando el correo:', e.message);
    }
  } else {
    console.log(`[mailer] SMTP no configurado — aviso guardado sin enviar. Para: ${dest.email} · Asunto: ${subject}`);
  }

  const { rows } = await db.query(
    `INSERT INTO emails (diagnostico_id, to_email, to_name, subject, body, status, error)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [diagnosticoId, dest.email, dest.nombre, subject, body, status, error]
  );
  return rows[0];
}

async function sendEmailNotif(diagnosticoId, establecimiento, productor, tipo, extra) {
  establecimiento = establecimiento || 'establecimiento sin nombre';
  productor = productor || 's/d';
  extra = extra || {};
  const provincia = await provinciaDelDiagnostico(diagnosticoId);
  const adj = extra.attachments;
  const enviados = [];
  const push = async (rol, subject, body) => {
    const m = await sendMail({ diagnosticoId, rol, provincia, subject, body, attachments: adj });
    if (m) enviados.push(m);
  };

  if (tipo === 'firma_tecnico') {
    await push('provincia', `[${SIGLA}] ${establecimiento} — listo para tu revisión`,
`El técnico de campo firmó el Diagnóstico de Ganadería Sostenible del establecimiento "${establecimiento}" (productor: ${productor}).

Te corresponde revisarlo y validarlo, o devolverlo con observaciones, como Responsable provincial.

Adjuntamos el PDF del diagnóstico con la firma del técnico de campo.`);
  }
  if (tipo === 'firma_provincia') {
    await push('cfi', `[${SIGLA}] ${establecimiento} — listo para validación de CFI`,
`El Responsable provincial validó y firmó el Diagnóstico de Ganadería Sostenible del establecimiento "${establecimiento}" (productor: ${productor}).

Te corresponde la validación técnica final y la emisión de la Conformidad Técnica.

Adjuntamos el PDF con las firmas del técnico de campo y del Responsable provincial.`);
  }
  if (tipo === 'firma_cfi') {
    const conObs = !!extra.conObservaciones;
    await push('tecnico', `[${SIGLA}] ${establecimiento} — validado por CFI${conObs ? ' (con observaciones)' : ''}`,
`El Diagnóstico de Ganadería Sostenible del establecimiento "${establecimiento}" (productor: ${productor}) fue validado técnicamente por CFI y queda habilitado para avanzar a la evaluación financiera.${conObs ? `

ATENCIÓN — quedó sujeto a complementar la siguiente información:
${extra.observaciones}` : ''}

Adjuntamos el PDF final con las tres firmas.`);
    await push('provincia', `[${SIGLA}] ${establecimiento} — proceso completado`,
`El Diagnóstico de Ganadería Sostenible del establecimiento "${establecimiento}" completó el circuito de firmas y fue validado por CFI.

Adjuntamos el PDF final con las tres firmas.`);
  }
  if (tipo === 'rechazo_provincia') {
    await push('tecnico', `[${SIGLA}] ${establecimiento} — devuelto por el Responsable provincial`,
`El Responsable provincial devolvió el diagnóstico del establecimiento "${establecimiento}" (productor: ${productor}).

Motivo:
${extra.motivo}

Te corresponde corregirlo y volver a firmarlo para reiniciar el circuito.`);
  }
  if (tipo === 'rechazo_cfi') {
    await push('provincia', `[${SIGLA}] ${establecimiento} — devuelto por CFI`,
`El equipo técnico de CFI devolvió el diagnóstico del establecimiento "${establecimiento}" (productor: ${productor}).

Motivo:
${extra.motivo}

El expediente volvió a tu instancia.`);
  }
  return enviados;
}

module.exports = { sendEmailNotif, sendMail, smtpConfigured };
