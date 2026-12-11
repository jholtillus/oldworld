// Security log for the back end: sign-ins, failed attempts, lockouts, two-step sign-in changes and
// settings changes, with the date, device, approximate location and address. Kept 180 days.
// Also emails the owner when someone signs in from a device not seen before, and when sign-in is locked
// after repeated failures.
const crypto = require('node:crypto');
const { db, getSetting, setSetting } = require('./db');
const config = require('./config');

const KEEP_DAYS = 180;
db.exec(`CREATE TABLE IF NOT EXISTS security_log (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS security_log_ts ON security_log (ts);`);

const LABELS = {
  signin: 'Signed in', signin_new_device: 'Signed in from a new device', signin_recovery: 'Signed in with a recovery code',
  signout: 'Signed out', bad_password: 'Wrong username or password', bad_code: 'Wrong two-step code', locked: 'Sign-in locked (too many attempts)',
  tfa_on: 'Two-step sign-in turned on', tfa_off: 'Two-step sign-in turned off', tfa_recovery: 'New recovery codes made',
  password: 'Password changed', settings: 'Settings saved', colors: 'Colours saved', email_template: 'Email template saved',
  nocount_link: 'New "don’t count" link made', alert_email: 'Alert address changed',
};
const WARN = new Set(['bad_password', 'bad_code', 'locked', 'signin_new_device', 'signin_recovery', 'tfa_off', 'password']);

function deviceOf(ua) {
  ua = String(ua || '');
  const b = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Unknown browser';
  const o = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown system';
  return `${b} on ${o}`;
}
const countryOf = (req) => String(req.get('cloudfront-viewer-country') || req.get('cf-ipcountry') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);

function log(req, kind, detail = '') {
  try {
    db.prepare('INSERT INTO security_log (ts, kind, detail, ip, country, device) VALUES (?,?,?,?,?,?)')
      .run(new Date().toISOString(), kind, String(detail).slice(0, 300), String(req.ip || '').slice(0, 64), countryOf(req), deviceOf(req.get('user-agent')));
  } catch (e) { console.error('Security log:', e.message); }
}

function list({ limit = 200, filter = 'all' } = {}) {
  const where = filter === 'warnings' ? `WHERE kind IN (${[...WARN].map(() => '?').join(',')})` : '';
  const rows = db.prepare(`SELECT * FROM security_log ${where} ORDER BY id DESC LIMIT ?`).all(...(filter === 'warnings' ? [...WARN] : []), Math.min(1000, limit));
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const count = (k) => db.prepare('SELECT COUNT(*) AS n FROM security_log WHERE kind = ? AND ts >= ?').get(k, since).n;
  return {
    rows: rows.map((r) => ({ ...r, label: LABELS[r.kind] || r.kind, warn: WARN.has(r.kind) })),
    last30: { signins: count('signin') + count('signin_new_device') + count('signin_recovery'), failed: count('bad_password') + count('bad_code'), locked: count('locked') },
    alertEmail: alertAddress(), mailReady: require('./mailer').configured(),
  };
}

function cleanup() {
  db.prepare('DELETE FROM security_log WHERE ts < ?').run(new Date(Date.now() - KEEP_DAYS * 864e5).toISOString());
}

// ---- new-device detection: a long-lasting marker on each browser you've signed in from ----
const DEVICE_COOKIE = 'ow_dev';
const hashToken = (t) => crypto.createHash('sha256').update(`oldworld-device:${t}`).digest('hex');
function readCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}
// Returns true when this browser hasn't signed in before (and remembers it from now on).
function checkDevice(req, res) {
  const known = getSetting('_known_devices', []) || [];
  const token = readCookie(req, DEVICE_COOKIE);
  if (token && known.includes(hashToken(token))) return false;
  const fresh = crypto.randomBytes(18).toString('base64url');
  res.cookie(DEVICE_COOKIE, fresh, { httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: 730 * 864e5, path: '/' });
  setSetting('_known_devices', [hashToken(fresh), ...known].slice(0, 50));
  return true;
}

// ---- email alerts ----
function alertAddress() { return getSetting('security_alert_email', '') || getSetting('email_test_address', ''); }
let lastLockAlert = 0;
async function alert(req, kind) {
  const to = alertAddress();
  const mailer = require('./mailer');
  if (!to || !mailer.configured()) return;
  if (kind === 'locked') { if (Date.now() - lastLockAlert < 3600e3) return; lastLockAlert = Date.now(); }
  const email = require('./email');
  const site = getSetting('site_title', 'Old World');
  const when = new Date().toLocaleString('en-US', { timeZone: getSetting('email_timezone', 'UTC'), dateStyle: 'long', timeStyle: 'short' });
  const where = [deviceOf(req.get('user-agent')), countryOf(req) && `in ${countryOf(req)}`, req.ip && `(address ${req.ip})`].filter(Boolean).join(' ');
  const msg = kind === 'locked'
    ? { subject: `${site}: back-end sign-in locked after failed attempts`, lead: 'Sign-in to the back end was locked for 15 minutes after repeated wrong passwords or codes.', what: 'If this was you, wait 15 minutes and try again. If it wasn’t, someone may be trying to guess your password: two-step sign-in keeps them out, and changing to a longer password helps.' }
    : { subject: `${site}: new sign-in to the back end`, lead: 'Someone signed in to the back end from a device that hasn’t been used before.', what: 'If this was you, there’s nothing to do. If it wasn’t, sign in now, change your password under Settings → Account, and make new recovery codes.' };
  const html = email.layout({ footer: false, preheader: msg.lead, body: `<p style="margin:0 0 14px">${email.esc(msg.lead)}</p>
<p style="margin:0 0 14px"><strong>When:</strong> ${email.esc(when)}<br><strong>Device:</strong> ${email.esc(where)}</p>
<p style="margin:0">${email.esc(msg.what)} The full record is under <strong>Security log</strong> in the back end.</p>` });
  try { await mailer.send({ to, subject: msg.subject, html, text: `${msg.lead}\n\nWhen: ${when}\nDevice: ${where}\n\n${msg.what}` }); }
  catch (e) { console.error('Security alert email failed:', e.message); }
}

module.exports = { log, list, cleanup, checkDevice, alert, LABELS };
