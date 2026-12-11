const crypto = require('node:crypto');
const config = require('./config');
const { getSetting, setSetting } = require('./db');

const COOKIE = 'ow_admin';
const SESSION_DAYS = 14;

function secret() {
  if (config.sessionSecret) return config.sessionSecret;
  let s = getSetting('_session_secret');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); setSetting('_session_secret', s); }
  return s;
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyHash(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === test.length && crypto.timingSafeEqual(expected, test);
}

// Ensure an admin password exists. Env var wins; otherwise a stored hash; otherwise generate one.
function initAdmin() {
  if (config.adminPassword) return;
  if (getSetting('_admin_hash')) return;
  const pw = crypto.randomBytes(9).toString('base64url');
  setSetting('_admin_hash', hashPassword(pw));
  console.log('\n================ Old World admin ================');
  console.log(` No ADMIN_PASSWORD set. Generated login:`);
  console.log(`   username: ${config.adminUser}`);
  console.log(`   password: ${pw}`);
  console.log(' Change it under Admin → Settings → Account.');
  console.log('================================================\n');
}

function checkCredentials(user, pw) {
  if (typeof user !== 'string' || typeof pw !== 'string') return false;
  const userOk = crypto.timingSafeEqual(
    crypto.createHash('sha256').update(user).digest(),
    crypto.createHash('sha256').update(config.adminUser).digest());
  const stored = getSetting('_admin_hash');
  let pwOk;
  if (stored) pwOk = verifyHash(pw, stored);
  else pwOk = crypto.timingSafeEqual(
    crypto.createHash('sha256').update(pw).digest(),
    crypto.createHash('sha256').update(config.adminPassword).digest());
  return userOk && pwOk;
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function unsign(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (data.exp < Date.now()) return null;
    // Sessions are invalidated when the password changes.
    if (data.v !== (getSetting('_session_version', 1))) return null;
    return data;
  } catch { return null; }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isAuthed(req) { return !!unsign(parseCookies(req)[COOKIE]); }

function login(res) {
  const token = sign({ exp: Date.now() + SESSION_DAYS * 864e5, v: getSetting('_session_version', 1) });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: SESSION_DAYS * 864e5, path: '/',
  });
}
function logout(res) { res.clearCookie(COOKIE, { path: '/' }); }

function changePassword(pw) {
  setSetting('_admin_hash', hashPassword(pw));
  setSetting('_session_version', getSetting('_session_version', 1) + 1);
}

function requireAuth(req, res, next) {
  if (isAuthed(req)) return next();
  res.status(401).json({ error: 'Not signed in' });
}

// Sign-in throttle: 10 failures per address per 15 minutes, and at most 30 failures from everyone
// together in 15 minutes (so guessing from many addresses at once is slowed down too).
const attempts = new Map();
let allFailures = [];
const WINDOW = 15 * 60e3;
function throttled(ip) {
  const now = Date.now();
  allFailures = allFailures.filter((t) => now - t < WINDOW);
  if (allFailures.length >= 30) return true;
  const a = attempts.get(ip);
  return !!(a && a.count >= 10 && now - a.first < WINDOW);
}
function recordFailure(ip) {
  const now = Date.now();
  allFailures.push(now);
  const a = attempts.get(ip);
  if (!a || now - a.first > WINDOW) attempts.set(ip, { count: 1, first: now });
  else a.count++;
  if (attempts.size > 10000) attempts.clear();
}

module.exports = { initAdmin, checkCredentials, isAuthed, login, logout, requireAuth, changePassword, throttled, recordFailure };
