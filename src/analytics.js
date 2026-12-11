// Built-in, privacy-friendly visitor statistics.
//
// What is stored for each event: the day and time, what happened (a page view, a sign-up, a shop click…),
// which page or post, the referring website's name, the country (from CloudFront), and the device type,
// browser and operating system. No cookies, no IP addresses, no names or email addresses.
//
// Visitors are counted with an anonymous code made from their connection details and a random value that
// changes every day and is then thrown away. The same person gets a new, unconnectable code each day, so
// nobody can be followed from one day to the next, and the stored code can't be turned back into anything.
// Detailed records are deleted after 13 months.
const crypto = require('node:crypto');
const { db } = require('./db');

const KEEP_DAYS = 395;

db.exec(`CREATE TABLE IF NOT EXISTS an_events (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '',
  post_id INTEGER,
  value TEXT NOT NULL DEFAULT '',
  num REAL,
  source TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  app INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS an_events_day ON an_events (day, type);
CREATE INDEX IF NOT EXISTS an_events_post ON an_events (post_id, type);`);

// ---- the daily secret behind the anonymous visitor code (kept only in memory) ----
let salt = { day: '', value: '' };
const today = () => new Date().toISOString().slice(0, 10);
function visitorCode(ip, ua) {
  const d = today();
  if (salt.day !== d) salt = { day: d, value: crypto.randomBytes(32).toString('hex') };
  return crypto.createHash('sha256').update(`${salt.value}|${ip}|${ua}`).digest('base64url').slice(0, 16);
}

// ---- reading the visitor's device and where they came from ----
const BOT = /bot|crawl|spider|slurp|preview|fetch|monitor|headless|lighthouse|python|curl|wget|httpclient|go-http|axios|node-fetch|facebookexternalhit|embedly|whatsapp|discord|telegram/i;
function device(ua) {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'Tablet';
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) return 'Phone';
  return 'Computer';
}
function browser(ua) {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Chrome|CriOS/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Other';
}
function os(ua) {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Other';
}
const SOURCES = [
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'X'], [/(^|\.)instagram\.com$|^l\.instagram\.com$/, 'Instagram'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'], [/(^|\.)threads\.net$/, 'Threads'], [/(^|\.)bsky\.(app|social)$/, 'Bluesky'],
  [/(^|\.)reddit\.com$/, 'Reddit'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)pinterest\./, 'Pinterest'],
  [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'], [/(^|\.)mastodon\.|\.social$/, 'Mastodon'],
  [/(^|\.)google\./, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'], [/(^|\.)(yahoo|yandex|ecosia|brave)\./, 'Other search'],
  [/(^|\.)kickstarter\.com$/, 'Kickstarter'], [/(^|\.)patreon\.com$/, 'Patreon'],
  [/mail\.|outlook\.|proton/, 'Email'],
];
function sourceName(ref, host, utm) {
  if (utm) return /^e-?mail/i.test(utm) ? 'Email' : String(utm).slice(0, 40);
  if (!ref) return 'Direct';
  let h = '';
  try { h = new URL(ref).hostname.replace(/^www\./, '').toLowerCase(); } catch { return 'Direct'; }
  if (!h || h === String(host || '').replace(/^www\./, '').split(':')[0]) return '';
  for (const [re, name] of SOURCES) if (re.test(h)) return name;
  return h.slice(0, 60);
}

const TYPES = new Set(['view', 'read', 'gallery', 'follow_submit', 'like', 'comment', 'share', 'shop', 'app_install', 'notify_on', 'feature_request', 'app_prompt']);
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, n);

// The visitor's own address (behind CloudFront and the proxy), used only for the daily code and never stored.
function clientAddress(req) {
  return req.ip || '';
}

// Records an event sent by a visitor's browser. Bots, previews and the author's own visits are ignored.
function record(req, input, { isAuthor = false } = {}) {
  const ua = String(req.get('user-agent') || '');
  if (!input || !TYPES.has(input.t) || !ua || BOT.test(ua) || isAuthor) return false;
  if (req.get('purpose') === 'prefetch' || req.get('sec-purpose')) return false;
  const now = new Date();
  const country = clip(req.get('cloudfront-viewer-country') || req.get('cf-ipcountry') || '', 2).toUpperCase().replace(/[^A-Z]/g, '');
  const post = Number.isInteger(Number(input.post)) && Number(input.post) > 0 ? Number(input.post) : null;
  const num = Number.isFinite(Number(input.n)) ? Number(input.n) : null;
  const src = input.t === 'view' && input.first ? sourceName(clip(input.ref, 500), req.get('host'), clip(input.utm, 40)) : '';
  db.prepare(`INSERT INTO an_events (ts, day, visitor, type, path, post_id, value, num, source, campaign, country, device, browser, os, app)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    now.toISOString(), now.toISOString().slice(0, 10), visitorCode(clientAddress(req), ua), input.t, clip(input.p, 200), post,
    clip(input.v, 120), num, src, clip(input.camp, 80), country === 'XX' ? '' : country, device(ua), browser(ua), os(ua), input.app ? 1 : 0,
  );
  return true;
}

// Events the server knows about directly (no visitor code: they aren't tied to a browser).
function recordServer(type, { value = '', num = null, post = null, campaign = '' } = {}) {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO an_events (ts, day, type, value, num, post_id, campaign) VALUES (?,?,?,?,?,?,?)')
    .run(now, now.slice(0, 10), type, clip(value, 120), num, post, clip(campaign, 80));
}

function cleanup() {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  db.prepare('DELETE FROM an_events WHERE day < ?').run(cutoff);
}

// ---- reports for the admin page ----
const dayStr = (d) => d.toISOString().slice(0, 10);
function rangeFor(days) {
  const end = new Date();
  const start = new Date(end.getTime() - (days - 1) * 864e5);
  const prevEnd = new Date(start.getTime() - 864e5);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 864e5);
  return { from: dayStr(start), to: dayStr(end), pFrom: dayStr(prevStart), pTo: dayStr(prevEnd) };
}

function summary(from, to) {
  const q = (sql, ...a) => db.prepare(sql).get(from, to, ...a);
  const v = q("SELECT COUNT(*) AS views, COUNT(DISTINCT day || visitor) AS visitors FROM an_events WHERE day BETWEEN ? AND ? AND type = 'view'");
  const count = (type) => q('SELECT COUNT(*) AS n FROM an_events WHERE day BETWEEN ? AND ? AND type = ?', type).n;
  return {
    visitors: v.visitors, views: v.views,
    follows: count('follow_confirm'), followSubmits: count('follow_submit'),
    likes: count('like'), comments: count('comment'), shares: count('share'),
    shopClicks: count('shop'),
    appInstalls: count('app_install'), emailClicks: q("SELECT COUNT(*) AS n FROM an_events WHERE day BETWEEN ? AND ? AND type = 'view' AND source = 'Email'").n,
    appVisits: q("SELECT COUNT(DISTINCT day || visitor) AS n FROM an_events WHERE day BETWEEN ? AND ? AND type = 'view' AND app = 1").n,
  };
}

function report(days) {
  days = [7, 30, 90, 365].includes(Number(days)) ? Number(days) : 30;
  const { from, to, pFrom, pTo } = rangeFor(days);
  const all = (sql, ...a) => db.prepare(sql).all(from, to, ...a);

  // Daily series (every day present, zeros included)
  const rows = Object.fromEntries(all("SELECT day, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM an_events WHERE day BETWEEN ? AND ? AND type = 'view' GROUP BY day").map((r) => [r.day, r]));
  const series = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) {
    const d = dayStr(new Date(t));
    series.push({ day: d, views: rows[d]?.views || 0, visitors: rows[d]?.visitors || 0 });
  }

  const dim = (col, extra = '', limit = 12) => all(`SELECT ${col} AS k, COUNT(DISTINCT day || visitor) AS visitors, COUNT(*) AS views FROM an_events
    WHERE day BETWEEN ? AND ? AND type = 'view' ${extra} GROUP BY ${col} ORDER BY visitors DESC, views DESC LIMIT ${limit}`);
  const titles = (ids) => {
    if (!ids.length) return {};
    const r = db.prepare(`SELECT id, type, title, body FROM posts WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
    return Object.fromEntries(r.map((p) => [p.id, { type: p.type, title: p.title || String(p.body || '').slice(0, 70) || `Post ${p.id}` }]));
  };
  const topPosts = all(`SELECT post_id AS id, COUNT(*) AS views, COUNT(DISTINCT day || visitor) AS visitors FROM an_events
    WHERE day BETWEEN ? AND ? AND type = 'view' AND post_id IS NOT NULL GROUP BY post_id ORDER BY views DESC LIMIT 15`);
  const depth = Object.fromEntries(all(`SELECT post_id AS id, AVG(num) AS avg, SUM(CASE WHEN num >= 90 THEN 1 ELSE 0 END) AS finished, COUNT(*) AS n
    FROM an_events WHERE day BETWEEN ? AND ? AND type = 'read' AND post_id IS NOT NULL GROUP BY post_id`).map((r) => [r.id, r]));
  const t = titles(topPosts.map((p) => p.id));
  const actionList = (type, limit = 10) => all(`SELECT value AS k, COUNT(*) AS n FROM an_events WHERE day BETWEEN ? AND ? AND type = ? AND value != '' GROUP BY value ORDER BY n DESC LIMIT ${limit}`, type);

  return {
    days, from, to,
    totals: summary(from, to), previous: summary(pFrom, pTo),
    series,
    pages: dim('path', "AND path != '' AND path NOT LIKE '/post/%'", 15),
    posts: topPosts.map((p) => ({ ...p, ...(t[p.id] || { title: `Deleted post ${p.id}`, type: '' }),
      readAvg: depth[p.id] ? Math.round(depth[p.id].avg) : null, finished: depth[p.id] ? Math.round((depth[p.id].finished / depth[p.id].n) * 100) : null })),
    sources: dim('source', "AND source != ''"),
    campaigns: all("SELECT campaign AS k, COUNT(*) AS views, COUNT(DISTINCT day || visitor) AS visitors FROM an_events WHERE day BETWEEN ? AND ? AND type = 'view' AND campaign != '' GROUP BY campaign ORDER BY views DESC LIMIT 12"),
    countries: dim('country', "AND country != ''"),
    countryUnknown: db.prepare("SELECT COUNT(*) AS n FROM an_events WHERE day BETWEEN ? AND ? AND type = 'view' AND country = ''").get(from, to).n,
    devices: dim('device'), browsers: dim('browser', '', 8), systems: dim('os', '', 8),
    app: dim("CASE WHEN app = 1 THEN 'Installed app' ELSE 'Browser' END"),
    gallery: actionList('gallery'),
    shop: actionList('shop'),
    followPrefs: actionList('follow_confirm'),
    followFrom: actionList('follow_submit'),
    live: db.prepare("SELECT COUNT(DISTINCT visitor) AS n FROM an_events WHERE type = 'view' AND ts >= ?").get(new Date(Date.now() - 30 * 60e3).toISOString()).n,
    keepDays: KEEP_DAYS,
  };
}

module.exports = { record, recordServer, report, cleanup, sourceName, device, browser, os };
