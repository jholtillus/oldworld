const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const config = require('./src/config');
const { db, now, getSetting, setSetting } = require('./src/db');
const shop = require('./src/shop');
const analytics = require('./src/analytics');
const twofactor = require('./src/twofactor');
const security = require('./src/security');
const push = require('./src/push');
const requests = require('./src/requests');
const { seed } = require('./src/seed');
const auth = require('./src/auth');
const posts = require('./src/posts');
const email = require('./src/email');
const community = require('./src/community');
const images = require('./src/images');
const ximport = require('./src/ximport');
const emailCrypto = require('./src/crypto');
const { DEFAULT_SETTINGS, PUBLIC_SETTING_KEYS, MENU, MENU_PAGES, THEME_VARS } = require('./src/content');

seed();
auth.initAdmin();

const app = express();
app.disable('x-powered-by');
// How many proxies sit in front of the site, so the visitor's own address can be found:
// 1 = one reverse proxy (Caddy, nginx, SWAG) — the default; 2 = a CDN such as CloudFront plus a reverse proxy;
// 0 = nothing in front (the site is reached directly).
const PROXY_HOPS = process.env.TRUST_PROXY_HOPS === undefined || process.env.TRUST_PROXY_HOPS === '' ? 1 : Math.max(0, Number(process.env.TRUST_PROXY_HOPS) || 0);
app.set('trust proxy', PROXY_HOPS || false);

// Origin lock (optional): when ORIGIN_SECRET is set, only requests carrying it are answered. CloudFront adds
// it as a custom header, so anyone who finds the server's own address can't go around CloudFront.
const ORIGIN_SECRET = process.env.ORIGIN_SECRET || '';
if (ORIGIN_SECRET) {
  app.use((req, res, next) => {
    const got = String(req.get('x-origin-verify') || '');
    if (got.length === ORIGIN_SECRET.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(ORIGIN_SECRET))) return next();
    if (req.path === '/api/timeline' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return next(); // container health check
    res.status(403).set('Cache-Control', 'no-store').end();
  });
}

// General request limit per visitor for the site's data requests: generous for real people,
// but a single address flooding the server is turned away early.
const apiHits = new Map();
app.use('/api', (req, res, next) => {
  if (req.path === '/a') return next(); // statistics have their own limit
  const now = Date.now();
  const h = apiHits.get(req.ip) || { n: 0, t: now };
  if (now - h.t > 60e3) { h.n = 0; h.t = now; }
  h.n++;
  apiHits.set(req.ip, h);
  if (apiHits.size > 50000) apiHits.clear();
  if (h.n > 240) return res.status(429).set({ 'Retry-After': '60', 'Cache-Control': 'no-store' }).json({ error: 'Too many requests. Please wait a minute.' });
  next();
});

// Security headers. The Content Security Policy tells browsers to run only this site's own scripts
// (plus Cloudflare's bot check), so injected code can't run even if a bug ever let it into a page.
app.use((req, res, next) => {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.locals.nonce = nonce;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://challenges.cloudflare.com",
    "media-src 'self' https:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; '));
  if (config.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// Anonymous visitor statistics sent by the site (see src/analytics.js for what is and isn't kept).
// "Don't count this device": a marker kept on the author's own browsers so their visits are left out.
const NOCOUNT = 'ow_nocount';
const isNoCount = (req) => new RegExp(`(?:^|;\\s*)${NOCOUNT}=1(?:;|$)`).test(req.headers.cookie || '');
function setNoCount(res, on) {
  if (on) res.cookie(NOCOUNT, '1', { httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: 3650 * 864e5, path: '/' });
  else res.clearCookie(NOCOUNT, { path: '/' });
}
function noCountToken(renew = false) {
  let t = getSetting('_nocount_token', '');
  if (!t || renew) { t = crypto.randomBytes(12).toString('hex'); setSetting('_nocount_token', t); }
  return t;
}
const beaconHits = new Map();
app.post('/api/a', express.text({ type: '*/*', limit: '4kb' }), (req, res) => {
  res.status(204).end();
  const now = Date.now();
  const hit = beaconHits.get(req.ip) || { n: 0, t: now };
  if (now - hit.t > 60e3) { hit.n = 0; hit.t = now; }
  if (++hit.n > 120) return; // more than 2 a second for a minute: not a person
  beaconHits.set(req.ip, hit);
  if (beaconHits.size > 5000) beaconHits.clear();
  let body; try { body = JSON.parse(req.body || '{}'); } catch { return; }
  try { analytics.record(req, body, { isAuthor: auth.isAuthed(req) || isNoCount(req) }); } catch (e) { console.error('Analytics:', e.message); }
});

app.use(express.json({ limit: '5mb' }));
app.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && req.headers.origin && !req.path.startsWith('/email/unsubscribe')) {
    try { if (new URL(req.headers.origin).host !== req.get('host')) return res.status(403).json({ error: 'Cross-site request blocked' }); } catch { return res.status(403).end(); }
  }
  next();
});
const viewer = (req) => ({ admin: auth.isAuthed(req), member: community.currentMember(req) });
app.use(express.urlencoded({ extended: false, limit: '20kb' }));

// ---------- helpers ----------
const allSettings = () => Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, getSetting(k, DEFAULT_SETTINGS[k])]));
const publicSettings = () => Object.fromEntries(PUBLIC_SETTING_KEYS.map((k) => [k, getSetting(k, DEFAULT_SETTINGS[k])]));

function menu() {
  const titles = Object.fromEntries(db.prepare('SELECT slug, title FROM pages').all().map((r) => [r.slug, r.title]));
  return MENU.map((m) => {
    if (m.kind === 'dropdown') return { ...m, label: getSetting(m.labelSetting), children: m.children.map((slug) => ({ slug, label: titles[slug] || slug })) };
    if (m.kind === 'page') return { ...m, label: titles[m.slug] || m.slug };
    if (m.kind === 'gallery') return { ...m, label: getSetting(m.labelSetting) };
    return m;
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

// Colours chosen on the admin Colors page, as a CSS block that overrides the defaults.
const HEX = /^#[0-9a-f]{6}$/i;
function themeColors() {
  const saved = getSetting('theme_colors', {}) || {};
  return Object.fromEntries(THEME_VARS.filter(([v]) => HEX.test(saved[v] || '')).map(([v]) => [v, saved[v]]));
}
function themeStyle() {
  const c = themeColors();
  const body = Object.entries(c).map(([v, val]) => `${v}: ${val};`).join(' ');
  return body ? `<style id="theme-colors">html[data-theme="dark"], :root { ${body} }</style>` : '';
}

const indexTemplate = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
function renderIndex(req, res, { openPost = null } = {}) {
  const s = publicSettings();
  const origin = config.publicUrl || `${req.protocol}://${req.get('host')}`;
  const title = openPost ? `${openPost.title || s.type_labels[openPost.type]} — ${s.site_title}` : `${s.site_title} — ${s.tagline}`;
  const desc = openPost ? (openPost.subtitle || openPost.excerpt || posts.plain(openPost.body).slice(0, 200)) : s.tagline;
  let image = s.header_image;
  if (openPost?.cover_image) image = openPost.cover_image;
  else if (openPost?.images?.[0]) image = openPost.images[0].src;
  else if (openPost?.video_id) image = `https://i.ytimg.com/vi/${openPost.video_id}/hqdefault.jpg`;
  image = images.variant(image, 'email'); // JPEG copy: every social network can show it
  if (image.startsWith('/')) image = origin + image;
  const meta = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:type" content="${openPost ? 'article' : 'website'}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join('\n  ');
  const counts = Object.fromEntries(posts.TYPES.map((t) => [t, 0]));
  for (const r of db.prepare("SELECT type, COUNT(*) AS n FROM posts WHERE status = 'published' GROUP BY type").all()) counts[r.type] = Number(r.n);
  const signup = { enabled: emailCrypto.ready(), formToken: email.formToken(), turnstile: process.env.TURNSTILE_SITE_KEY || '' };
  const boot = { settings: s, menu: menu(), openPost, counts, signup };
  res.type('html').send(indexTemplate
    .replace('<!--META-->', meta)
    .replace('<meta name="theme-color" content="#1b181a">', `<meta name="theme-color" content="${themeColors()['--bg'] || '#1b181a'}">`)
    .replace('<!--BOOT-->', `${themeStyle()}<script nonce="${res.locals.nonce}">window.__OLDWORLD__=${jsonForScript(boot)};</script>`));
}

// ---------- public site ----------
app.get('/', (req, res) => renderIndex(req, res));
app.get('/post/:id', (req, res) => {
  const row = db.prepare("SELECT * FROM posts WHERE id = ? AND status = 'published'").get(Number(req.params.id));
  if (!row) return res.redirect('/');
  renderIndex(req, res, { openPost: posts.hydrate(row) });
});

app.get('/api/posts', (req, res) => {
  const data = posts.feed(req.query);
  const stats = community.postStats(data.posts.map((p) => p.id), viewer(req));
  data.posts = data.posts.map((p) => ({ ...p, ...stats[p.id] }));
  res.json(data);
});
app.get('/api/posts/:id', (req, res) => {
  const row = db.prepare("SELECT * FROM posts WHERE id = ? AND status = 'published'").get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found' });
  const p = posts.hydrate(row);
  res.json({ ...p, ...community.postStats([p.id], viewer(req))[p.id], edits: community.editLog(p.id) });
});

// Products for the Support page carousel (cached; refreshed in the background)
app.get('/api/shop-products', (req, res) => {
  const c = getSetting('shop_carousel_enabled', true) ? shop.cached() : { products: [] };
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ products: c.products || [] });
});

// Small logo in place of the site name (menu bar, back end, email pages). Falls back to the name as text.
function smallLogoTag(siteEscaped, height) {
  const src = getSetting('small_logo_image', '');
  if (!src || !/^\/(uploads|img)\/[\w./-]+$/.test(src)) return siteEscaped;
  return `<img src="${E(images.variant(src, '640'))}" alt="${siteEscaped}" style="display:block;height:${height}px;width:auto;max-width:240px">`;
}
// Name and small logo for the back end's sign-in screen and sidebar (public: shown before signing in).
app.get('/api/brand', (req, res) => res.json({ title: getSetting('site_title', 'Old World'), small_logo: getSetting('small_logo_image', '') ? images.variant(getSetting('small_logo_image', ''), '640') : '' }));

// Private link that marks a device as the author's without signing in (or undoes it).
app.get('/notme/:token', (req, res) => {
  const t = getSetting('_nocount_token', '');
  const given = String(req.params.token || '');
  if (!t || given.length !== t.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(t))) return badLink(res);
  const undo = req.query.undo === '1';
  setNoCount(res, !undo);
  res.set('Cache-Control', 'no-store');
  emailPage(res, undo ? 'Counted again' : 'Not counted', undo
    ? `<h1>This device is counted again</h1><p>Visits from this browser will show up in the statistics.</p><p><a class="btn" href="/">Go to the site</a> <a class="btn quiet" href="/notme/${E(given)}">Stop counting it</a></p>`
    : `<h1>This device won't be counted</h1><p>Visits from this browser are now left out of the site statistics, whether or not you're signed in. This lasts until you clear the browser's data.</p><p><a class="btn" href="/">Go to the site</a> <a class="btn quiet" href="/notme/${E(given)}?undo=1">Count it again</a></p>`);
});

app.get('/api/me', (req, res) => {
  const v = viewer(req);
  res.json({
    admin: v.admin, comments_enabled: getSetting('comments_enabled', true),
    member: v.member ? { id: v.member.id, name: v.member.display_name, app_prompt: v.member.app_prompt || '', app_prompt_at: v.member.app_prompt_at || null } : null,
    author: community.author(),
  });
});
// The "get the app" prompt on phones: "no" = never again; × = ask again in 30 days.
// ---------- community: accounts, comments, likes ----------
app.post('/api/me/app-prompt', (req, res) => {
  const v = viewer(req);
  if (!v.member) return res.status(401).json({ error: 'Not signed in' });
  const action = req.body && req.body.action;
  if (action === 'never') db.prepare("UPDATE subscribers SET app_prompt = 'never' WHERE id = ?").run(v.member.id);
  else if (action === 'later') db.prepare('UPDATE subscribers SET app_prompt_at = ? WHERE id = ?').run(now(), v.member.id);
  else return res.status(400).json({ error: 'Unknown action' });
  res.json({ ok: true });
});
app.post('/api/me/name', (req, res) => {
  const v = viewer(req);
  if (!v.member) return res.status(401).json({ error: 'Please sign in first.' });
  const r = community.setName(v.member, req.body.name);
  r.error ? res.status(400).json(r) : res.json(r);
});
app.post('/api/me/signout', (req, res) => { community.signOut(res); res.json({ ok: true }); });
app.post('/api/member/signin', async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true });
  if (email.rateLimited(req.ip)) return res.status(429).json({ error: 'Too many requests from here. Please try again later.' });
  if (!(await email.verifyTurnstile(b.turnstile, req.ip))) return res.status(400).json({ error: 'The bot check did not pass. Please try again.' });
  const r = await email.requestSignIn({ email: b.email });
  r.error ? res.status(400).json(r) : res.json(r);
});

const sendResult = (res, r) => (r.error ? res.status(r.needsAccount ? 401 : 400).json(r) : res.json(r));
// After a comment is posted: a notification to the person replied to, and an alert for the author.
function commentNotices(r, v) {
  if (r.error || !r.comment) return r;
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(r.comment.id);
  if (!c) return r;
  const name = v.admin ? community.author().name : (v.member && v.member.display_name) || 'Someone';
  if (c.status === 'visible') push.replyNotice(c, name).catch(() => {});
  if (!v.admin) push.adminAlert(c.status === 'pending' ? 'pending' : 'comments', {
    title: c.status === 'pending' ? `Comment waiting for approval from ${name}` : `New comment from ${name}`, body: c.body,
  }).catch(() => {});
  return r;
}
app.get('/api/posts/:id/comments', (req, res) => res.json(community.thread({ postId: Number(req.params.id) }, viewer(req))));
app.post('/api/posts/:id/comments', (req, res) => { const v = viewer(req); sendResult(res, commentNotices(community.addComment({ postId: Number(req.params.id), parentId: req.body.parent_id, body: req.body.body }, v), v)); });
app.post('/api/posts/:id/like', (req, res) => sendResult(res, community.toggleLike('post', req.params.id, viewer(req))));
app.get('/api/community', (req, res) => res.json(community.communityFeed(req.query, viewer(req))));
app.get('/api/community/timeline', (req, res) => res.json(community.communityTimeline(viewer(req))));
app.post('/api/community', (req, res) => { const v = viewer(req); sendResult(res, commentNotices(community.addComment({ body: req.body.body, parentId: req.body.parent_id }, v), v)); });
app.get('/api/comments/:id/thread', (req, res) => {
  const c = db.prepare('SELECT id, post_id, parent_id FROM comments WHERE id = ?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (c.post_id) return res.json({ post_id: c.post_id });
  let root = c;
  while (root.parent_id) root = db.prepare('SELECT id, post_id, parent_id FROM comments WHERE id = ?').get(root.parent_id) || { ...root, parent_id: null };
  res.json({ root_id: root.id, comments: community.thread({ rootId: root.id }, viewer(req)) });
});
app.post('/api/comments/:id/like', (req, res) => sendResult(res, community.toggleLike('comment', req.params.id, viewer(req))));
app.post('/api/comments/:id/report', (req, res) => {
  const r = community.report(req.params.id, viewer(req));
  if (!r.error) {
    const c = db.prepare('SELECT body FROM comments WHERE id = ?').get(Number(req.params.id));
    if (c) push.adminAlert('reported', { title: 'A comment was reported', body: c.body }).catch(() => {});
  }
  sendResult(res, r);
});

// ---------- "Request a feature" ----------
app.post('/api/feature-requests', (req, res) => {
  const b = req.body || {};
  const age = b.ft ? email.formAge(b.ft) : null;
  const v = viewer(req);
  const r = requests.add({ body: b.body, name: b.name, website: b.website, ageSeconds: age }, { ip: req.ip, member: v.member });
  if (r.error) return res.status(400).json(r);
  if (!r.ignored) push.adminAlert('requests', { title: `Feature request${r.name ? ` from ${r.name}` : ''}`, body: r.body, url: '/admin/#/requests' }).catch(() => {});
  res.json({ ok: true });
});

// ---------- app notifications (visitors) ----------
app.get('/api/push/key', (req, res) => {
  const offered = push.settings().offered;
  res.json({ key: push.publicKey(), topics: Object.entries(push.VISITOR_TOPICS).filter(([k]) => offered[k]).map(([k, label]) => ({ k, label })) });
});
app.post('/api/push/subscribe', (req, res) => {
  const v = viewer(req);
  const r = push.subscribe(req.body && req.body.subscription, req.body && req.body.prefs, { memberId: v.member ? v.member.id : null, ua: req.get('user-agent') });
  r.error ? res.status(400).json(r) : res.json(r);
});
app.post('/api/push/state', (req, res) => res.json(push.state(req.body && req.body.endpoint)));
app.post('/api/push/prefs', (req, res) => {
  const v = viewer(req);
  const r = push.updatePrefs(req.body && req.body.endpoint, req.body && req.body.prefs, v.member ? v.member.id : null);
  r.error ? res.status(400).json(r) : res.json(r);
});
app.post('/api/push/unsubscribe', (req, res) => res.json(push.unsubscribe(req.body && req.body.endpoint)));
app.delete('/api/comments/:id', (req, res) => sendResult(res, community.deleteComment(req.params.id, viewer(req))));
app.post('/api/comments/:id/moderate', (req, res) => {
  if (!auth.isAuthed(req)) return res.status(401).json({ error: 'Not allowed' });
  sendResult(res, community.moderate(req.params.id, req.body || {}));
});

// YouTube thumbnails, served from this site so share images can include them.
const ytCache = new Map();
app.get('/img/yt/:id.jpg', async (req, res) => {
  const id = req.params.id;
  if (!/^[\w-]{11}$/.test(id)) return res.status(404).end();
  try {
    let buf = ytCache.get(id);
    if (!buf) {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
      if (!r.ok) return res.status(404).end();
      buf = Buffer.from(await r.arrayBuffer());
      if (ytCache.size > 300) ytCache.clear();
      ytCache.set(id, buf);
    }
    res.set('Cache-Control', 'public, max-age=86400').type('jpg').send(buf);
  } catch { res.status(502).end(); }
});
app.get('/api/timeline', (req, res) => res.json(posts.timeline(req.query.types)));
app.get('/api/pages/:slug', (req, res) => {
  const row = db.prepare('SELECT slug, title, html, updated_at FROM pages WHERE slug = ?').get(req.params.slug);
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.json(row);
});

const galleryList = () => db.prepare('SELECT id, src, caption FROM gallery ORDER BY sort, id').all();
app.get('/api/gallery', (req, res) => res.json(galleryList()));

// ---------- follower email: sign-up and self-service pages ----------
app.post('/api/subscribe', async (req, res) => {
  const b = req.body || {};
  const ok = () => res.json({ ok: true });
  // Honeypot: a hidden field people never see. Bots fill it in; pretend it worked.
  if (b.website) return ok();
  const age = email.formAge(b.ft);
  if (age === null || age > 86400 * 2) return res.status(400).json({ error: 'This page has been open a long time. Please reload it and try again.' });
  if (age < 3) return ok(); // filled in faster than a person can type
  if (email.rateLimited(req.ip)) return res.status(429).json({ error: 'Too many sign-ups from here. Please try again later.' });
  if (!(await email.verifyTurnstile(b.turnstile, req.ip))) return res.status(400).json({ error: 'The bot check did not pass. Please try again.' });
  const r = await email.subscribe({ email: b.email, daily: b.daily, weekly: b.weekly, book: b.book });
  if (r.error) return res.status(400).json({ error: r.error });
  ok();
});

const E = email.esc;
function emailPage(res, title, inner, status = 200) {
  inner = String(inner).replace(/<script>/g, `<script nonce="${res.locals.nonce}">`);
  const site = E(getSetting('site_title', 'Old World'));
  res.status(status).type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${E(title)} — ${site}</title><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/img/favicon-32.png" type="image/png" sizes="32x32"><link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<link rel="stylesheet" href="/vendor/fonts/sorts-mill-goudy/400.css"><link rel="stylesheet" href="/vendor/fonts/sorts-mill-goudy/400-italic.css">
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1b181a;color:#ece3d4;font:18px/1.6 'Sorts Mill Goudy',Georgia,serif;padding:20px;box-sizing:border-box}
.card{width:min(520px,100%);background:#262226;border:1px solid #3e373b;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.45)}
.top{background:#20241d;color:#f3ead9;padding:18px 26px;font:400 26px 'Sorts Mill Goudy',Georgia,serif}.top a{color:inherit;text-decoration:none}
.bar{height:4px;background:#8495a5}a{color:#a8b68f}.in{padding:26px}h1{font:400 26px 'Sorts Mill Goudy',Georgia,serif;margin:0 0 12px}
p{margin:0 0 14px}.btn{display:inline-block;border:0;border-radius:999px;background:#5f6a52;color:#fbf4e8;padding:12px 24px;font:400 17px 'Sorts Mill Goudy',Georgia,serif;cursor:pointer;text-decoration:none}
.btn.quiet{background:none;color:#d4907f;padding:8px 0;text-decoration:underline}
.btn-row{display:flex;flex-wrap:wrap;gap:10px}.btn.app{background:#8495a5;color:#141214}
.phone-only{display:none}@media (pointer:coarse) and (max-width:900px){.phone-only{display:inline-block}div.phone-only{display:flex}}
.app-callout{align-items:center;gap:14px;margin:4px 0 16px;padding:14px 16px;border-radius:12px;background:#27303a;border:1px solid #8495a5}
.app-callout img{border-radius:10px;flex:none}.app-callout p{margin:0;font-size:18px;line-height:1.35;color:#f3ead9}.opts{display:grid;gap:10px;margin:6px 0 18px}
.opt{display:flex;gap:10px;align-items:center;padding:10px 14px;border:1px solid #3e373b;border-radius:10px;background:#1f1c1f;cursor:pointer}
.opt input{width:18px;height:18px;accent-color:#8495a5}.note{font-size:15px;color:#a9a193}.err{color:#d4907f}hr{border:0;border-top:1px solid #3e373b;margin:22px 0}
</style></head><body><div class="card"><div class="top"><a href="/">${smallLogoTag(site, 34)}</a></div><div class="bar"></div><div class="in">${inner}</div></div></body></html>`);
}
const badLink = (res) => emailPage(res, 'Link not valid', '<h1>This link is not valid</h1><p>It may have expired or already been used. You can sign up again from the <a href="/">website</a>.</p>', 400);

function prefsForm(sub, t, msg = '') {
  const box = (k) => `<label class="opt"><input type="checkbox" name="${k}" value="1" ${sub[k] ? 'checked' : ''}> ${E(email.PREF_LABELS[k])}</label>`;
  return `<h1>Your email settings</h1>
${sub.status === 'unsubscribed' ? '<p>You are currently <strong>unsubscribed</strong>. Choose an option and save to start following again.</p>' : '<p>Choose what you would like to receive.</p>'}
${msg}<form method="post" action="/email/manage"><input type="hidden" name="t" value="${E(t)}">
<div class="opts">${box('daily')}${box('weekly')}${box('book')}</div>
<p class="note">Everyone who follows also gets one email when the book is ready.</p>
<button class="btn" type="submit">Save</button></form>
${sub.status !== 'unsubscribed' ? `<hr><form method="post" action="/email/unsubscribe"><input type="hidden" name="t" value="${E(t)}"><button class="btn quiet" type="submit">Unsubscribe from everything</button></form>` : ''}
<script>document.querySelectorAll('input[type=checkbox]').forEach(function(c){c.addEventListener('change',function(){var b=document.querySelector('[name=book]');if(c===b&&b.checked){document.querySelector('[name=daily]').checked=false;document.querySelector('[name=weekly]').checked=false}else if(c!==b&&c.checked){b.checked=false}})})</script>`;
}

// Confirming and signing in happen through a button (a POST), so email security scanners that open every
// link can't confirm or sign in on someone's behalf. For people, the page presses the button by itself.
const autoSubmit = (label, action, fields) => `<p class="note" id="auto-msg">${E(label)}…</p>
<form method="post" action="${action}" id="auto-form">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${E(v)}">`).join('')}
<button class="btn" type="submit" id="auto-btn">Continue</button></form>
<script>document.getElementById('auto-btn').style.visibility='hidden';document.getElementById('auto-form').submit();setTimeout(function(){document.getElementById('auto-btn').style.visibility='visible';document.getElementById('auto-msg').textContent='If nothing happens, press Continue.'},4000)</script>`;
app.get('/email/confirm', (req, res) => {
  const sub = email.subFromToken('confirm', req.query.t);
  if (!sub) return badLink(res);
  if (sub.status === 'confirmed') return emailPage(res, 'Already confirmed', `<h1>You're already following</h1><p>Nothing more to do.</p><p><a class="btn" href="/">Visit the site</a></p>`);
  emailPage(res, 'Confirming', `<h1>Confirming your email</h1>${autoSubmit('One moment', '/email/confirm', { t: req.query.t })}`);
});
app.post('/email/confirm', (req, res) => {
  const sub = email.subFromToken('confirm', req.body.t);
  if (!sub) return badLink(res);
  if (sub.status !== 'confirmed') {
    analytics.recordServer('follow_confirm', { value: email.prefsList(sub) });
    push.adminAlert('followers', { title: 'New follower', body: `Someone started following (${email.prefsList(sub)}).`, url: '/admin/#/followers' }).catch(() => {});
  }
  email.confirm(sub);
  community.signIn(res, sub.id);
  emailPage(res, 'Confirmed', `<h1>You're following Old World</h1><p>Thank you. You'll receive: <strong>${E(email.prefsList(sub))}</strong>.</p>
${nameForm(sub, req.body.t)}`);
});
function nameForm(sub, t, msg = '') {
  return `<hr><h1 style="font-size:22px">Your name for comments</h1>
<p>You're now signed in on this device, so you can comment on posts and join the community. Choose the name shown with your comments.</p>
${msg}<form method="post" action="/email/name"><input type="hidden" name="t" value="${E(t)}">
<input name="name" maxlength="40" required value="${E(sub.display_name || '')}" placeholder="e.g. Alex" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #3e373b;background:#1f1c1f;color:#ece3d4;font:17px 'Sorts Mill Goudy',Georgia,serif;margin:0 0 12px">
<div class="phone-only app-callout"><img src="/img/icon-192.png" alt="" width="44" height="44"><p>If you want the quickest route to updates, save the page as an app.</p></div>
<div class="btn-row"><button class="btn" type="submit" name="then" value="site">Save name and go to the site</button>
<button class="btn app phone-only" type="submit" name="then" value="app">Save name and get the app</button></div></form>`;
}
app.post('/email/name', (req, res) => {
  const sub = email.subFromToken('confirm', req.body.t) || email.subFromToken('manage', req.body.t);
  if (!sub) return badLink(res);
  const r = community.setName(sub, req.body.name);
  if (r.error) return emailPage(res, 'Your name', nameForm(sub, req.body.t, `<p class="err">${E(r.error)}</p>`).replace('<hr>', ''));
  community.signIn(res, sub.id);
  // From a phone: "get the app" opens the install steps; either way this phone has now been offered the app.
  const phone = /iPhone|iPad|iPod|Android/i.test(req.get('user-agent') || '');
  res.redirect(303, req.body.then === 'app' ? '/?community=1&getapp=1' : phone ? '/?community=1&appoffered=1' : '/?community=1');
});

// Sign-in links from email: GET shows a button so link scanners can't sign anyone in.
app.get('/email/signin', (req, res) => {
  const sub = email.subFromSignin(req.query.t, req.query.ts);
  if (!sub) return emailPage(res, 'Link expired', '<h1>This sign-in link has expired</h1><p>Sign-in links work for 60 minutes. Ask for a new one from the <a href="/">website</a>.</p>', 400);
  emailPage(res, 'Signing in', `<h1>Signing you in</h1>${autoSubmit('One moment', '/email/signin', { t: req.query.t, ts: req.query.ts })}`);
});
app.post('/email/signin', (req, res) => {
  const sub = email.subFromSignin(req.body.t, req.body.ts);
  if (!sub || sub.banned) return badLink(res);
  community.signIn(res, sub.id);
  if (!sub.display_name) return emailPage(res, 'Your name', nameForm(sub, email.manageToken(sub.id)).replace('<hr>', ''));
  res.redirect(303, '/');
});

app.get('/email/test-link', (req, res) => emailPage(res, 'This was a test email',
  '<p>In real emails, “Change what you receive” opens the follower’s own settings, where they can choose daily, weekly or book-only updates, and “Unsubscribe” stops their emails in one click.</p><p>This test went to an address that is not a follower, so there are no settings to show. Sign up with this address on the site, then send another test, to try the real links.</p>'));
app.get('/email/manage', (req, res) => {
  const sub = email.subFromToken('manage', req.query.t);
  if (!sub) return badLink(res);
  emailPage(res, 'Email settings', prefsForm(sub, req.query.t));
});
app.post('/email/manage', (req, res) => {
  const sub = email.subFromToken('manage', req.body.t);
  if (!sub) return badLink(res);
  const r = email.updatePrefs(sub, req.body);
  const fresh = email.subFromToken('manage', req.body.t);
  emailPage(res, 'Email settings', prefsForm(fresh, req.body.t, r.error ? `<p class="err">${E(r.error)}</p>` : '<p><strong>Saved.</strong></p>'));
});

// GET shows a button; POST unsubscribes (also the target of one-click List-Unsubscribe from mail apps).
app.get('/email/unsubscribe', (req, res) => {
  const sub = email.subFromToken('manage', req.query.t);
  if (!sub) return badLink(res);
  emailPage(res, 'Unsubscribe', `<h1>Unsubscribe?</h1><p>You'll stop receiving all Old World emails.</p>
<form method="post" action="/email/unsubscribe"><input type="hidden" name="t" value="${E(req.query.t)}"><button class="btn" type="submit">Unsubscribe</button></form>
<hr><p class="note">Prefer fewer emails? <a href="/email/manage?t=${E(req.query.t)}">Change what you receive</a> instead.</p>`);
});
app.post('/email/unsubscribe', (req, res) => {
  const t = req.body.t || req.query.t;
  const sub = email.subFromToken('manage', t);
  if (!sub) return badLink(res);
  email.unsubscribe(sub);
  emailPage(res, 'Unsubscribed', `<h1>You're unsubscribed</h1><p>You won't receive any more Old World emails.</p>
<p class="note">Changed your mind? <a href="/email/manage?t=${E(t)}">Sign back up</a>.</p>`);
});

// ---------- admin ----------
app.post('/admin/login', (req, res) => {
  const ip = req.ip;
  if (auth.throttled(ip)) {
    if (!lockLogged.has(ip) || Date.now() - lockLogged.get(ip) > 15 * 60e3) { lockLogged.set(ip, Date.now()); security.log(req, 'locked'); security.alert(req, 'locked'); }
    return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  }
  const { username, password, code } = req.body || {};
  if (!auth.checkCredentials(username, password)) {
    auth.recordFailure(ip);
    security.log(req, 'bad_password', typeof username === 'string' && username !== config.adminUser ? `username tried: ${username.slice(0, 40)}` : '');
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  const signedIn = (extra = '') => {
    const isNew = security.checkDevice(req, res);
    security.log(req, extra === 'recovery' ? 'signin_recovery' : isNew ? 'signin_new_device' : 'signin');
    if (isNew || extra === 'recovery') security.alert(req, 'new_device');
  };
  // Two-step sign-in: after the password, a code from the authenticator app (or a recovery code).
  if (twofactor.enabled()) {
    if (!code) return res.json({ needCode: true });
    const r = twofactor.verify(code);
    if (!r.ok) { auth.recordFailure(ip); security.log(req, 'bad_code'); return res.status(401).json({ needCode: true, error: 'That code didn’t work. Use the newest code from your authenticator app, or a recovery code.' }); }
    auth.login(res);
    signedIn(r.usedRecovery ? 'recovery' : '');
    return res.json({ ok: true, recoveryLeft: r.usedRecovery ? r.recoveryLeft : undefined });
  }
  auth.login(res);
  signedIn();
  res.json({ ok: true });
});
const lockLogged = new Map();
app.post('/admin/logout', (req, res) => { if (auth.isAuthed(req)) security.log(req, 'signout'); auth.logout(res); res.json({ ok: true }); });
app.get('/admin/session', (req, res) => res.json({ authed: auth.isAuthed(req) }));

const api = express.Router();
api.use(auth.requireAuth);

api.get('/posts', (req, res) => {
  const rows = db.prepare('SELECT * FROM posts ORDER BY published_at DESC, id DESC').all();
  res.json(rows.map((r) => posts.hydrate(r, { full: false })));
});
api.get('/posts/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.json({ ...posts.hydrate(row), excerpt: row.excerpt });
});
api.post('/posts', (req, res) => {
  const { post, error } = posts.validate(req.body || {});
  if (error) return res.status(400).json({ error });
  res.json({ id: posts.insert(post) });
});
api.put('/posts/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) return res.status(404).json({ error: 'Not found' });
  const { post, error } = posts.validate(req.body || {});
  if (error) return res.status(400).json({ error });
  const before = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  posts.update(id, post);
  community.logEdit(before, post, req.body.edit_note);
  res.json({ id });
});
api.delete('/posts/:id', (req, res) => {
  community.deletePostData(Number(req.params.id));
  db.prepare('DELETE FROM posts WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
api.delete('/demo-posts', (req, res) => {
  const r = db.prepare('DELETE FROM posts WHERE is_demo = 1').run();
  res.json({ deleted: Number(r.changes) });
});
api.post('/youtube-check', (req, res) => res.json({ id: posts.youtubeId(req.body.url) }));

api.get('/pages', (req, res) => {
  const inDropdown = MENU.find((m) => m.kind === 'dropdown').children;
  const rows = db.prepare('SELECT slug, title, updated_at FROM pages').all().filter((r) => MENU_PAGES.includes(r.slug))
    .map((r) => ({ ...r, location: inDropdown.includes(r.slug) ? `${getSetting('main_menu_label')} dropdown` : r.slug === 'privacy' ? 'Footer link' : 'Top menu' }));
  rows.sort((a, b) => MENU_PAGES.indexOf(a.slug) - MENU_PAGES.indexOf(b.slug));
  res.json(rows);
});
api.get('/pages/:slug', (req, res) => {
  const row = db.prepare('SELECT * FROM pages WHERE slug = ?').get(req.params.slug);
  row ? res.json(row) : res.status(404).json({ error: 'Not found' });
});
api.put('/pages/:slug', (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 200);
  if (!title) return res.status(400).json({ error: 'A title is required.' });
  const r = db.prepare('UPDATE pages SET title = ?, html = ?, updated_at = ? WHERE slug = ?')
    .run(title, posts.cleanRich(req.body.html), now(), req.params.slug);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

api.get('/settings', (req, res) => res.json({
  settings: allSettings(),
  demoPosts: Number(db.prepare('SELECT COUNT(*) AS n FROM posts WHERE is_demo = 1').get().n),
}));
api.put('/settings', (req, res) => {
  security.log(req, 'settings');
  const input = req.body || {};
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!(key in input)) continue;
    let v = input[key];
    const def = DEFAULT_SETTINGS[key];
    if (typeof def === 'number') v = Number(v) || 0;
    else if (typeof def === 'boolean') v = !!v;
    else if (Array.isArray(def)) v = (Array.isArray(v) ? v : String(v).split(',')).map(Number).filter((n) => n > 0).slice(0, 8);
    else if (typeof def === 'object') v = Object.fromEntries(Object.keys(def).map((k) => [k, String(v?.[k] || def[k]).slice(0, 40)]));
    else v = String(v ?? '').slice(0, 1000);
    if (key === 'progress_percent') v = Math.min(100, Math.max(0, Math.round(v * 10) / 10));
    if (key === 'header_height') v = Math.min(100, Math.max(15, v));
    setSetting(key, v);
  }
  res.json({ settings: allSettings() });
});
// Two-step sign-in settings
api.get('/2fa', (req, res) => res.json(twofactor.status()));
api.post('/2fa/setup', async (req, res) => {
  if (twofactor.enabled()) return res.status(400).json({ error: 'Two-step sign-in is already on.' });
  res.json(await twofactor.beginSetup(config.adminUser));
});
api.post('/2fa/confirm', (req, res) => {
  const r = twofactor.confirmSetup(req.body && req.body.code);
  if (r.error) return res.status(400).json(r);
  security.log(req, 'tfa_on');
  res.json(r);
});
const needPasswordAndCode = (req, res) => {
  const { password, code } = req.body || {};
  if (auth.throttled(req.ip)) { res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' }); return false; }
  if (!auth.checkCredentials(config.adminUser, String(password || ''))) { auth.recordFailure(req.ip); security.log(req, 'bad_password', 'while changing two-step settings'); res.status(400).json({ error: 'Your password is incorrect.' }); return false; }
  if (!twofactor.verify(code).ok) { auth.recordFailure(req.ip); security.log(req, 'bad_code', 'while changing two-step settings'); res.status(400).json({ error: 'That code didn’t work.' }); return false; }
  return true;
};
api.post('/2fa/disable', (req, res) => { if (!needPasswordAndCode(req, res)) return; twofactor.disable(); security.log(req, 'tfa_off'); res.json({ ok: true }); });
api.post('/2fa/recovery', (req, res) => { if (!needPasswordAndCode(req, res)) return; security.log(req, 'tfa_recovery'); res.json({ recoveryCodes: twofactor.regenerateRecovery() }); });

// Feature requests
api.get('/requests', (req, res) => res.json(requests.list(String(req.query.status || 'all'))));
api.get('/requests/count', (req, res) => res.json({ new: requests.newCount() }));
api.put('/requests/:id', (req, res) => { const r = requests.update(req.params.id, req.body || {}); r.error ? res.status(404).json(r) : res.json(r); });
api.delete('/requests/:id', (req, res) => res.json(requests.remove(req.params.id)));

// Notifications page
api.get('/push', (req, res) => res.json({ settings: push.settings(), visitorTopics: push.VISITOR_TOPICS, adminTopics: push.ADMIN_TOPICS, stats: push.stats(), key: push.publicKey() }));
api.put('/push', (req, res) => { security.log(req, 'settings', 'notification settings'); res.json({ settings: push.saveSettings(req.body || {}) }); });
api.post('/push/device', (req, res) => {
  const sub = req.body && req.body.subscription;
  const current = sub ? push.state(sub.endpoint) : { on: false };
  const r = push.subscribe(sub, current.on ? current.prefs : {}, { admin: true, ua: req.get('user-agent') });
  r.error ? res.status(400).json(r) : res.json(r);
});
api.post('/push/device/state', (req, res) => res.json(push.state(req.body && req.body.endpoint)));
api.post('/push/device/off', (req, res) => res.json(push.adminOff(req.body && req.body.endpoint)));
api.post('/push/test', async (req, res) => { const r = await push.test(req.body && req.body.endpoint); r.error ? res.status(400).json(r) : res.json(r); });

// Security log page
api.get('/security', (req, res) => res.json(security.list({ filter: req.query.filter === 'warnings' ? 'warnings' : 'all' })));
api.put('/security/alert-email', (req, res) => {
  const to = String((req.body && req.body.email) || '').trim();
  if (to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: 'Enter a valid email address, or leave it empty.' });
  setSetting('security_alert_email', to.slice(0, 254));
  security.log(req, 'alert_email');
  res.json({ ok: true });
});

api.post('/password', (req, res) => {
  const { current, next } = req.body || {};
  if (!auth.checkCredentials(config.adminUser, String(current || ''))) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (String(next || '').length < 10) return res.status(400).json({ error: 'Use at least 10 characters.' });
  auth.changePassword(String(next));
  security.log(req, 'password');
  auth.login(res);
  res.json({ ok: true });
});
// Page-art library for the "Page Art" gallery
const safeSrc = (u) => (/^\/uploads\/[\w.-]+$/.test(String(u || '')) || /^https:\/\//.test(String(u || '')) ? String(u) : '');
api.get('/gallery', (req, res) => res.json(galleryList()));
api.post('/gallery', (req, res) => {
  const items = (Array.isArray(req.body.items) ? req.body.items : []).map((i) => ({ src: safeSrc(i.src), caption: String(i.caption || '').slice(0, 300) })).filter((i) => i.src);
  if (!items.length) return res.status(400).json({ error: 'No images to add.' });
  let sort = Number(db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM gallery').get().m);
  const ins = db.prepare('INSERT INTO gallery (src, caption, sort, created_at) VALUES (?,?,?,?)');
  for (const i of items) ins.run(i.src, i.caption, ++sort, now());
  res.json(galleryList());
});
api.put('/gallery/order', (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number);
  const upd = db.prepare('UPDATE gallery SET sort = ? WHERE id = ?');
  ids.forEach((id, i) => upd.run(i + 1, id));
  res.json(galleryList());
});
api.put('/gallery/:id', (req, res) => {
  db.prepare('UPDATE gallery SET caption = ? WHERE id = ?').run(String(req.body.caption || '').slice(0, 300), Number(req.params.id));
  res.json({ ok: true });
});
api.delete('/gallery/:id', (req, res) => {
  db.prepare('DELETE FROM gallery WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Followers
api.get('/subscribers', (req, res) => res.json(email.listSubscribers()));
api.put('/members/:id', (req, res) => { community.setBanned(req.params.id, !!req.body.banned); res.json({ ok: true }); });
api.get('/comments', (req, res) => res.json({ comments: community.adminList(String(req.query.filter || 'all')), counts: community.counts() }));
api.put('/comments/:id', (req, res) => sendResult(res, community.moderate(req.params.id, req.body || {})));
api.delete('/comments/:id', (req, res) => sendResult(res, community.deleteComment(req.params.id, { admin: true })));
api.get('/posts/:id/edits', (req, res) => res.json(community.editLog(Number(req.params.id))));
api.get('/subscribers.csv', (req, res) => {
  const want = String(req.query.status || 'confirmed');
  const rows = email.listSubscribers().filter((s) => want === 'all' || s.status === want);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['email,status,any_day_new_post,weekly_update,only_when_book_ready,signed_up,confirmed,unsubscribed']
    .concat(rows.map((s) => [s.email, s.status, s.daily ? 'yes' : 'no', s.weekly ? 'yes' : 'no', s.book ? 'yes' : 'no', s.created_at, s.confirmed_at, s.unsubscribed_at].map(q).join(',')))
    .join('\r\n');
  res.setHeader('Content-Disposition', `attachment; filename="oldworld-followers-${want}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/csv').send(csv);
});
api.delete('/subscribers/:id', (req, res) => { email.deleteSubscriber(Number(req.params.id)); res.json({ ok: true }); });
api.get('/email/status', (req, res) => res.json(email.status()));
api.post('/email/test', async (req, res) => {
  const to = String(req.body.to || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(to)) return res.status(400).json({ error: 'Enter the address to send the test to.' });
  setSetting('email_test_address', to);
  try {
    await email.sendTest({ to, subject: req.body.subject, html: req.body.html });
    res.json({ ok: true });
  } catch (e) { res.status(502).json({ error: `Sending failed: ${e.message}` }); }
});
// Email template page
api.get('/email-template', (req, res) => res.json({ template: email.tpl(), defaults: email.TPL_DEFAULTS, testAddress: getSetting('email_test_address', ''), logo: getSetting('logo_image', '') }));
api.put('/email-template', (req, res) => { security.log(req, 'email_template'); res.json({ template: email.saveTemplate((req.body && req.body.template) || {}) }); });
api.post('/email-template/preview', (req, res) => res.json(email.renderSample(req.body && req.body.template, req.body && req.body.kind)));
api.post('/email-template/test', async (req, res) => {
  const to = String(req.body.to || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(to)) return res.status(400).json({ error: 'Enter the address to send the test to.' });
  setSetting('email_test_address', to);
  try { await email.sendSample({ to, template: req.body.template, kind: req.body.kind }); res.json({ ok: true }); }
  catch (e) { res.status(502).json({ error: `Sending failed: ${e.message}` }); }
});
api.get('/announcements', (req, res) => res.json(email.listAnnouncements()));
api.post('/announcements', (req, res) => {
  const subject = String(req.body.subject || '').trim().slice(0, 200);
  if (!subject || !String(req.body.html || '').trim()) return res.status(400).json({ error: 'Add a subject and a message.' });
  try {
    const recipients = email.sendAnnouncement({ subject, html: req.body.html, audience: req.body.audience });
    if (req.body.push) push.announcement(subject, posts.plain(req.body.html)).catch(() => {});
    res.json({ recipients });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Shop carousel status and manual refresh
api.get('/shop-products', (req, res) => res.json({ source: shop.shopSource(), ...(getSetting('shop_products_cache', null) || {}) }));
api.post('/shop-products/refresh', async (req, res) => res.json({ source: shop.shopSource(), ...(await shop.refresh()) }));

// Analytics page
api.get('/analytics', (req, res) => res.json(analytics.report(req.query.days)));
api.get('/analytics/device', (req, res) => res.json({ excluded: isNoCount(req), link: `/notme/${noCountToken()}` }));
api.post('/analytics/device', (req, res) => { const on = !!(req.body && req.body.exclude); setNoCount(res, on); res.json({ excluded: on }); });
api.post('/analytics/link', (req, res) => { security.log(req, 'nocount_link'); res.json({ link: `/notme/${noCountToken(true)}` }); });

// Colors page
api.get('/theme', (req, res) => res.json({ vars: THEME_VARS.map(([v, label, group, def]) => ({ v, label, group, def })), colors: themeColors() }));
api.put('/theme', (req, res) => {
  security.log(req, 'colors');
  const input = (req.body && req.body.colors) || {};
  const allowed = new Set(THEME_VARS.map(([v]) => v));
  const clean = Object.fromEntries(Object.entries(input).filter(([v, val]) => allowed.has(v) && HEX.test(String(val))));
  setSetting('theme_colors', clean);
  res.json({ colors: themeColors() });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (req, file, cb) => {
      const ext = ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif' })[file.mimetype];
      cb(null, `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 12 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|gif|webp|avif)$/.test(file.mimetype)),
});
api.post('/upload', upload.array('files', 12), async (req, res) => {
  const out = [];
  for (const f of req.files || []) out.push({ src: await images.processUpload(f.path), name: f.originalname });
  res.json({ files: out });
});

// Import a public post from X: text and full-resolution images (processed like any upload)
api.post('/import-x', async (req, res) => {
  const r = await ximport.importPost(req.body && req.body.url);
  r.error ? res.status(400).json(r) : res.json(r);
});

// Storage: usage, unused images, converting older uploads
api.get('/storage', (req, res) => res.json(images.stats()));
api.post('/storage/cleanup', (req, res) => res.json(images.deleteUnused()));
api.post('/storage/optimize', async (req, res) => res.json(await images.optimizeExisting()));

app.use('/admin/api', api);
app.use('/admin/api', (err, req, res, next) => {
  res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image is larger than 25 MB.' : err.message });
});

app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(__dirname, 'admin', 'index.html')));
app.use('/admin', express.static(path.join(__dirname, 'admin'), { index: false }));

// ---------- static ----------
// Images can't be embedded by other websites (hotlinking). Visits from this site, email programs,
// apps and link previews (which send no referring page) still work.
app.use('/uploads', (req, res, next) => {
  const ref = req.get('referer');
  if (!ref) return next();
  let host = '';
  try { host = new URL(ref).host; } catch { return next(); }
  if (host === req.get('host') || (config.publicUrl && host === new URL(config.publicUrl).host)) return next();
  res.status(403).set('Cache-Control', 'no-store').end();
});
// Untouched originals (which can contain camera and location data) are never served.
app.use('/uploads/originals', (req, res) => res.status(404).end());
app.use('/uploads', express.static(config.uploadDir, { maxAge: '30d', immutable: true, dotfiles: 'deny' }));
for (const font of ['sorts-mill-goudy']) {
  app.use(`/vendor/fonts/${font}`, express.static(path.join(__dirname, 'node_modules', '@fontsource', font), { maxAge: '30d' }));
}
// The service worker must always be fresh so app updates reach installed copies promptly.
app.get('/sw.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.set('Service-Worker-Allowed', '/'); res.sendFile(path.join(__dirname, 'public', 'sw.js')); });
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: config.production ? '1h' : 0 }));
app.use((req, res) => res.status(404).type('text').send('Not found'));

app.listen(config.port, () => {
  console.log(`Old World running at http://localhost:${config.port}`);
  email.start();
  push.start();
});
