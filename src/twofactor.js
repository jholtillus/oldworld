// Two-step sign-in for the back end: a 6-digit code from an authenticator app (Google Authenticator,
// 1Password, Authy, Microsoft Authenticator…), standard TOTP (RFC 6238), plus single-use recovery codes.
//
// The app's secret is stored encrypted with the server's encryption key (EMAIL_KEY), which is kept outside
// the database and backups, so a stolen database or backup doesn't give away the codes. Recovery codes are
// stored only as one-way hashes.
const crypto = require('node:crypto');
const { getSetting, setSetting } = require('./db');
const C = require('./crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function fromBase32(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const STEP = 30;
function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromBase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
// Accepts the current code or the one either side of it (allows for a phone clock that's slightly off).
// Returns the matching time step, or -1. A step already used can't be used again.
function matchStep(secret, code, lastStep = -1) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) return -1;
  const now = Math.floor(Date.now() / 1000 / STEP);
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue;
    const a = Buffer.from(codeAt(secret, s)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return s;
  }
  return -1;
}

// ---- storage ----
const seal = (secret) => (C.ready() ? C.encryptEmail(secret) : `plain:${secret}`);
const unseal = (stored) => (String(stored).startsWith('plain:') ? String(stored).slice(6) : (C.decryptEmail(stored) || '').toUpperCase());
const state = () => getSetting('_2fa', null) || { enabled: false };
const enabled = () => !!state().enabled;
const hashCode = (c) => crypto.createHash('sha256').update(`oldworld-recovery:${String(c).toLowerCase().replace(/[^a-z0-9]/g, '')}`).digest('hex');

function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const s = toBase32(crypto.randomBytes(7)).toLowerCase().slice(0, 10);
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
  return { codes, hashes: codes.map(hashCode) };
}

// Step 1 of setting up: a new secret, shown as a QR code to scan.
async function beginSetup(account) {
  const secret = toBase32(crypto.randomBytes(20));
  setSetting('_2fa_pending', { secret: seal(secret), created: Date.now() });
  const issuer = getSetting('site_title', 'Old World');
  const uri = `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  const qr = await require('qrcode').toString(uri, { type: 'svg', margin: 1, color: { dark: '#1b181a', light: '#ffffff' } });
  return { qr, secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri };
}
// Step 2: the first code from the app proves it's set up correctly. Returns the recovery codes (shown once).
function confirmSetup(code) {
  const p = getSetting('_2fa_pending', null);
  if (!p || Date.now() - p.created > 30 * 60e3) return { error: 'The setup expired. Start again.' };
  const secret = unseal(p.secret);
  const step = matchStep(secret, code);
  if (step < 0) return { error: 'That code didn’t match. Check the time on your phone is set automatically, then try the newest code.' };
  const rc = newRecoveryCodes();
  setSetting('_2fa', { enabled: true, secret: p.secret, lastStep: step, recovery: rc.hashes, since: new Date().toISOString() });
  setSetting('_2fa_pending', null);
  return { ok: true, recoveryCodes: rc.codes };
}

// Checks a code at sign-in: an authenticator code, or one of the recovery codes (each works once).
function verify(code) {
  const st = state();
  if (!st.enabled) return { ok: true };
  const raw = String(code || '').trim();
  if (/^\d[\d\s]{4,}$/.test(raw)) {
    const step = matchStep(unseal(st.secret), raw, st.lastStep ?? -1);
    if (step < 0) return { ok: false };
    setSetting('_2fa', { ...st, lastStep: step });
    return { ok: true };
  }
  const h = hashCode(raw);
  const i = (st.recovery || []).findIndex((x) => crypto.timingSafeEqual(Buffer.from(x), Buffer.from(h)));
  if (i < 0) return { ok: false };
  const recovery = st.recovery.filter((_, j) => j !== i);
  setSetting('_2fa', { ...st, recovery });
  return { ok: true, usedRecovery: true, recoveryLeft: recovery.length };
}

function disable() { setSetting('_2fa', { enabled: false }); setSetting('_2fa_pending', null); }
function regenerateRecovery() {
  const st = state();
  if (!st.enabled) return null;
  const rc = newRecoveryCodes();
  setSetting('_2fa', { ...st, recovery: rc.hashes });
  return rc.codes;
}
const status = () => { const st = state(); return { enabled: !!st.enabled, since: st.since || null, recoveryLeft: st.enabled ? (st.recovery || []).length : 0 }; };

module.exports = { enabled, beginSetup, confirmSetup, verify, disable, regenerateRecovery, status, codeAt, toBase32, matchStep };
