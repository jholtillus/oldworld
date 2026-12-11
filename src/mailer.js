// Outgoing email over SMTP (Amazon SES, Postmark, Mailgun, etc.). Configured by environment variables.
const nodemailer = require('nodemailer');

const env = (k, d = '') => process.env[k] || d;
const configured = () => !!(env('SMTP_HOST') && env('SMTP_USER') && env('SMTP_PASS') && env('MAIL_FROM'));

let transport = null;
function getTransport() {
  if (!transport) {
    const port = Number(env('SMTP_PORT', '587'));
    transport = nodemailer.createTransport({
      host: env('SMTP_HOST'),
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
      pool: true,
      maxConnections: 2,
    });
  }
  return transport;
}

// Emails per second; Amazon SES starts accounts at 1/sec in the sandbox, 14/sec in production.
const rate = () => Math.max(0.2, Number(env('MAIL_RATE', '2')) || 2);

async function send({ to, subject, html, text, headers = {} }) {
  if (!configured()) throw new Error('Email sending is not configured');
  return getTransport().sendMail({ from: env('MAIL_FROM'), to, subject, html, text, headers });
}

async function verify() {
  if (!configured()) return { ok: false, error: 'Not configured' };
  try { await getTransport().verify(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
}

module.exports = { configured, send, verify, rate };
