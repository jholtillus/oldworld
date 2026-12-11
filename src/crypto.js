// Subscriber email protection.
//
// Email addresses are never stored in plain text. Each one is encrypted with AES-256-GCM using
// EMAIL_KEY, which lives in the server's environment (/etc/oldworld.env), NOT in the database.
// A copy of the database or a backup on its own therefore reveals no addresses.
// A keyed fingerprint (HMAC-SHA256) of the address lets the site detect duplicates without decrypting.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

let KEY = null;

function loadKey() {
  const hex = process.env.EMAIL_KEY || '';
  if (/^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, 'hex');
  if (hex) console.error('EMAIL_KEY must be 64 hexadecimal characters. Email sign-ups are disabled.');
  if (config.production) return null;
  // Local development only: keep a throwaway key next to (not inside) the database.
  const file = path.join(config.dataDir, '..', '.dev-email-key');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
}

function key() {
  if (KEY === null) KEY = loadKey() || false;
  return KEY || null;
}
const ready = () => !!key();

// Separate sub-keys so the encryption key is never used directly for hashing or tokens.
const subkey = (label) => crypto.createHmac('sha256', key()).update(`oldworld:${label}`).digest();

const normalizeEmail = (e) => String(e || '').trim().toLowerCase();

function encryptEmail(email) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', subkey('enc'), iv);
  const enc = Buffer.concat([c.update(normalizeEmail(email), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${enc.toString('base64url')}`;
}

function decryptEmail(stored) {
  try {
    const [v, iv, tag, enc] = String(stored).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', subkey('enc'), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}

const emailHash = (email) => crypto.createHmac('sha256', subkey('hash')).update(normalizeEmail(email)).digest('hex');

// Links in emails carry a signed token instead of the address: "<id>.<signature>".
function token(purpose, id, salt = '') {
  const sig = crypto.createHmac('sha256', subkey('token')).update(`${purpose}:${id}:${salt}`).digest('base64url').slice(0, 32);
  return `${id}.${sig}`;
}
function checkToken(purpose, t, saltFor) {
  const m = String(t || '').match(/^(\d+)\.([\w-]{32})$/);
  if (!m || !ready()) return null;
  const id = Number(m[1]);
  const expected = token(purpose, id, saltFor(id) ?? '').split('.')[1];
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(expected)) ? id : null;
}

// General text (kept exactly as given, unlike email addresses which are lower-cased first).
function encryptText(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', subkey('text'), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `t1:${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${enc.toString('base64url')}`;
}
function decryptText(stored) {
  try {
    const [v, iv, tag, enc] = String(stored).split(':');
    if (v !== 't1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', subkey('text'), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}

module.exports = { ready, normalizeEmail, encryptEmail, decryptEmail, encryptText, decryptText, emailHash, token, checkToken };
