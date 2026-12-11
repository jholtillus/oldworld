// App notifications (Web Push). Phones and browsers that allow it receive notifications through Apple's and
// Google's push services; this server signs each one with its own key pair (VAPID), created automatically.
//
// Visitors choose what they get on each device: new notes, videos and articles, replies to their comments,
// and announcements. The author chooses which of those are offered, and gets their own alerts (new comments,
// reported comments, comments waiting for approval, new followers) on the devices they turn on in the back end.
const webpush = require('web-push');
const { db, now, getSetting, setSetting } = require('./db');
const C = require('./crypto');
const config = require('./config');

db.exec(`CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  prefs TEXT NOT NULL DEFAULT '{}',
  member_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  device TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_sent_at TEXT,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS push_subs_member ON push_subs (member_id);`);
{ // posts remember whether their notification has gone out
  const cols = db.prepare('PRAGMA table_info(posts)').all().map((c) => c.name);
  if (!cols.includes('pushed')) {
    db.exec('ALTER TABLE posts ADD COLUMN pushed INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE posts SET pushed = 1'); // everything already published counts as announced
  }
}

// What visitors can choose, and the author's own alerts.
const VISITOR_TOPICS = {
  dispatch: 'New notes', video: 'New videos', article: 'New articles',
  replies: 'Replies to my comments', announcements: 'Announcements (including when the project is ready)',
};
const ADMIN_TOPICS = {
  comments: 'New comments', reported: 'Reported comments', pending: 'Comments waiting for approval', followers: 'New followers', requests: 'Feature requests',
};
const DEFAULT_SETTINGS = {
  offered: Object.fromEntries(Object.keys(VISITOR_TOPICS).map((k) => [k, true])),
  admin: Object.fromEntries(Object.keys(ADMIN_TOPICS).map((k) => [k, true])),
};
function settings() {
  const s = getSetting('push_settings', {}) || {};
  return { offered: { ...DEFAULT_SETTINGS.offered, ...(s.offered || {}) }, admin: { ...DEFAULT_SETTINGS.admin, ...(s.admin || {}) } };
}
function saveSettings(input = {}) {
  const clean = (src, keys) => Object.fromEntries(Object.keys(keys).map((k) => [k, !!(src || {})[k]]));
  setSetting('push_settings', { offered: clean(input.offered, VISITOR_TOPICS), admin: clean(input.admin, ADMIN_TOPICS) });
  return settings();
}

// ---- keys ----
let configured = null;
function keys() {
  let k = getSetting('_vapid', null);
  if (!k || !k.publicKey) {
    const fresh = webpush.generateVAPIDKeys();
    k = { publicKey: fresh.publicKey, privateKey: C.ready() ? C.encryptText(fresh.privateKey) : `plain:${fresh.privateKey}` };
    setSetting('_vapid', k);
  }
  const priv = String(k.privateKey).startsWith('plain:') ? k.privateKey.slice(6) : C.decryptText(k.privateKey);
  return { publicKey: k.publicKey, privateKey: priv };
}
function setup() {
  if (configured !== null) return configured;
  try {
    const k = keys();
    const subject = config.publicUrl && /^https:/.test(config.publicUrl) ? config.publicUrl : 'mailto:notifications@example.com';
    webpush.setVapidDetails(subject, k.publicKey, k.privateKey);
    configured = true;
  } catch (e) { console.error('Notifications are unavailable:', e.message); configured = false; }
  return configured;
}
const publicKey = () => (setup() ? keys().publicKey : '');

// ---- devices ----
const validSub = (s) => s && typeof s.endpoint === 'string' && /^https:\/\/[^\s]{10,1000}$/.test(s.endpoint)
  && s.keys && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string' && s.keys.p256dh.length < 200 && s.keys.auth.length < 100;
// A visitor's choices are kept even for topics the author has switched off for now (those simply aren't
// sent), so switching a topic back on restores it for everyone who had chosen it.
function cleanPrefs(p = {}, before = {}) {
  return Object.fromEntries(Object.keys(VISITOR_TOPICS).map((k) => [k, k in (p || {}) ? !!p[k] : !!before[k]]));
}
const offeredOnly = (prefs) => { const o = settings().offered; return Object.fromEntries(Object.entries(prefs).filter(([k]) => o[k])); };
function deviceLabel(ua) {
  ua = String(ua || '');
  const o = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return b ? `${b} on ${o}` : o;
}
function subscribe(sub, prefs, { memberId = null, admin = false, ua = '' } = {}) {
  if (!validSub(sub)) return { error: 'This device could not be set up for notifications.' };
  const existing = db.prepare('SELECT * FROM push_subs WHERE endpoint = ?').get(sub.endpoint);
  const p = cleanPrefs(prefs, existing ? JSON.parse(existing.prefs || '{}') : {});
  if (existing) {
    db.prepare('UPDATE push_subs SET p256dh=?, auth=?, prefs=?, member_id=COALESCE(?, member_id), is_admin=MAX(is_admin, ?), device=?, failures=0 WHERE id=?')
      .run(sub.keys.p256dh, sub.keys.auth, JSON.stringify(p), memberId, admin ? 1 : 0, deviceLabel(ua), existing.id);
  } else {
    db.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, prefs, member_id, is_admin, device, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(sub.endpoint, sub.keys.p256dh, sub.keys.auth, JSON.stringify(p), memberId, admin ? 1 : 0, deviceLabel(ua), now());
  }
  return { ok: true, prefs: offeredOnly(p) };
}
function findByEndpoint(endpoint) { return db.prepare('SELECT * FROM push_subs WHERE endpoint = ?').get(String(endpoint || '')); }
function updatePrefs(endpoint, prefs, memberId = null) {
  const s = findByEndpoint(endpoint);
  if (!s) return { error: 'Notifications aren’t on for this device.' };
  const p = cleanPrefs(prefs, JSON.parse(s.prefs || '{}'));
  db.prepare('UPDATE push_subs SET prefs = ?, member_id = COALESCE(?, member_id) WHERE id = ?').run(JSON.stringify(p), memberId, s.id);
  return { ok: true, prefs: offeredOnly(p) };
}
function state(endpoint) {
  const s = findByEndpoint(endpoint);
  return s ? { on: true, prefs: offeredOnly(JSON.parse(s.prefs || '{}')), admin: !!s.is_admin } : { on: false };
}
function unsubscribe(endpoint) { db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(String(endpoint || '')); return { ok: true }; }
function adminOff(endpoint) { db.prepare('UPDATE push_subs SET is_admin = 0 WHERE endpoint = ?').run(String(endpoint || '')); return { ok: true }; }

// ---- sending ----
async function sendTo(rows, payload) {
  if (!rows.length || !setup()) return { sent: 0, failed: 0 };
  const body = JSON.stringify(payload);
  let sent = 0, failed = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 2 * 86400, urgency: 'normal', topic: payload.topic });
        db.prepare('UPDATE push_subs SET last_sent_at = ?, failures = 0 WHERE id = ?').run(now(), s.id);
        sent++;
      } catch (e) {
        failed++;
        // The device turned notifications off or the app was removed: forget it.
        if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE id = ?').run(s.id);
        else db.prepare('UPDATE push_subs SET failures = failures + 1 WHERE id = ?').run(s.id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker));
  db.prepare('DELETE FROM push_subs WHERE failures >= 20').run(); // gave up on devices that keep failing
  return { sent, failed };
}
const withTopic = (topic) => db.prepare('SELECT * FROM push_subs').all().filter((s) => { try { return !!JSON.parse(s.prefs || '{}')[topic]; } catch { return false; } });
const icon = '/img/icon-192.png';
const clip = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

// New posts: sent once each, when published (including posts scheduled for later).
async function announcePosts() {
  if (!setup()) return;
  const due = db.prepare("SELECT * FROM posts WHERE status = 'published' AND pushed = 0 AND is_demo = 0 AND published_at <= ?").all(now());
  if (!due.length) return;
  const posts = require('./posts');
  const images = require('./images');
  const labels = getSetting('type_labels', { video: 'Video', dispatch: 'Note', article: 'Article' });
  const site = getSetting('site_title', 'Old World');
  const offered = settings().offered;
  for (const row of due) {
    db.prepare('UPDATE posts SET pushed = 1 WHERE id = ?').run(row.id);
    if (Date.now() - Date.parse(row.published_at) > 2 * 86400e3) continue; // old posts aren't announced
    if (!offered[row.type]) continue;
    const p = posts.hydrate(row, { full: false });
    const img = p.type === 'article' ? p.cover_image : p.images?.[0]?.src;
    await sendTo(withTopic(row.type), {
      title: p.type === 'article' ? `${site}: ${clip(p.title, 80)}` : `New ${String(labels[p.type] || p.type).toLowerCase()} from ${site}`,
      body: clip(p.type === 'article' ? (p.subtitle || p.excerpt) : (p.title || p.body), 160) || `A new ${String(labels[p.type]).toLowerCase()} is up.`,
      url: `/post/${p.id}`, icon, image: img && !/\.svg$/i.test(img) ? images.variant(img, 'email') : undefined, topic: `post-${p.id}`,
    });
  }
}

// Someone replied to a comment: tell the comment's writer (not if they replied to themselves).
async function replyNotice(comment, authorName) {
  if (!comment.parent_id || !settings().offered.replies) return;
  const parent = db.prepare('SELECT * FROM comments WHERE id = ?').get(comment.parent_id);
  if (!parent || !parent.member_id || parent.member_id === comment.member_id) return;
  const rows = db.prepare('SELECT * FROM push_subs WHERE member_id = ?').all(parent.member_id)
    .filter((s) => { try { return JSON.parse(s.prefs || '{}').replies; } catch { return false; } });
  const url = comment.post_id ? `/#/post/${comment.post_id}/c${comment.id}` : `/#/thread/${comment.id}`;
  await sendTo(rows, { title: `${clip(authorName, 40)} replied to your comment`, body: clip(comment.body, 160), url, icon, topic: `reply-${parent.id}` });
}

// Announcements sent from the back end can also go out as a notification.
async function announcement(subject, text) {
  if (!settings().offered.announcements) return { sent: 0, failed: 0 };
  return sendTo(withTopic('announcements'), { title: clip(subject, 90), body: clip(text, 180), url: '/', icon, topic: 'announcement' });
}

// The author's own alerts.
async function adminAlert(kind, { title, body, url = '/admin/#/community' }) {
  if (!settings().admin[kind]) return;
  await sendTo(db.prepare('SELECT * FROM push_subs WHERE is_admin = 1').all(), { title, body: clip(body, 160), url, icon, topic: `admin-${kind}` });
}
async function test(endpoint) {
  const s = endpoint ? findByEndpoint(endpoint) : null;
  const rows = s ? [s] : db.prepare('SELECT * FROM push_subs WHERE is_admin = 1').all();
  if (!rows.length) return { error: 'Turn on notifications on this device first.' };
  return sendTo(rows, { title: `${getSetting('site_title', 'Old World')} test notification`, body: 'Notifications are working on this device.', url: '/admin/#/notifications', icon, topic: 'test' });
}

function stats() {
  const all = db.prepare('SELECT prefs, is_admin, device FROM push_subs').all();
  const by = Object.fromEntries(Object.keys(VISITOR_TOPICS).map((k) => [k, 0]));
  for (const s of all) { try { const p = JSON.parse(s.prefs || '{}'); for (const k of Object.keys(by)) if (p[k]) by[k]++; } catch { /* skip */ } }
  return { devices: all.filter((s) => !s.is_admin || Object.values(JSON.parse(s.prefs || '{}')).some(Boolean)).length, byTopic: by,
    adminDevices: all.filter((s) => s.is_admin).map((s) => s.device) };
}

function start() {
  setup();
  setTimeout(() => announcePosts().catch((e) => console.error('Notifications:', e.message)), 8000);
  setInterval(() => announcePosts().catch((e) => console.error('Notifications:', e.message)), 60e3);
}

module.exports = {
  VISITOR_TOPICS, ADMIN_TOPICS, settings, saveSettings, publicKey, subscribe, updatePrefs, state, unsubscribe, adminOff,
  announcePosts, replyNotice, announcement, adminAlert, test, stats, start, sendTo,
};
