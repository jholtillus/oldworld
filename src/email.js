// Follower email system: sign-up (double opt-in), preferences, digests, announcements and the send queue.
const dns = require('node:dns').promises;
const { db, now, getSetting, setSetting } = require('./db');
const C = require('./crypto');
const mailer = require('./mailer');
const config = require('./config');
const posts = require('./posts');
const images = require('./images');

const siteUrl = () => config.publicUrl || `http://localhost:${config.port}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- Bot and junk protection ---------------- */
const DISPOSABLE = new Set(`mailinator.com guerrillamail.com guerrillamail.net guerrillamail.org sharklasers.com grr.la 10minutemail.com
10minutemail.net temp-mail.org tempmail.com tempmail.net tempmailo.com yopmail.com yopmail.net trashmail.com trashmail.net
getnada.com nada.email dispostable.com maildrop.cc mailnesia.com mintemail.com mohmal.com throwawaymail.com fakeinbox.com
emailondeck.com spamgourmet.com mailcatch.com tempr.email discard.email moakt.com burnermail.io inboxkitten.com
33mail.com spambox.us mytemp.email tempinbox.com getairmail.com mailpoof.com`.split(/\s+/));

const EMAIL_RE = /^[^\s@"(),:;<>[\]\\]{1,64}@([a-z0-9-]+\.)+[a-z]{2,}$/i;

async function domainAcceptsMail(domain) {
  if (process.env.EMAIL_SKIP_DNS_CHECK === '1' && !config.production) return true; // local development only
  try {
    const mx = await Promise.race([dns.resolveMx(domain), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 4000))]);
    if (mx.length) return true;
  } catch (e) {
    if (e.message === 'timeout') return true; // don't block people because DNS was slow
    if (!['ENOTFOUND', 'ENODATA', 'ESERVFAIL'].includes(e.code)) return true;
  }
  // No MX: a domain can still receive mail at its A record.
  try { return (await dns.resolve4(domain)).length > 0; } catch { return false; }
}

// Per-IP and site-wide sign-up limits (in memory).
const hits = new Map();
let globalHits = [];
function rateLimited(ip) {
  const t = Date.now();
  const hour = 3600e3;
  globalHits = globalHits.filter((x) => t - x < hour);
  const list = (hits.get(ip) || []).filter((x) => t - x < hour);
  if (list.length >= 5 || globalHits.length >= 300) return true;
  list.push(t); hits.set(ip, list); globalHits.push(t);
  return false;
}

// Time-trap: the page carries a signed timestamp; forms posted within 3 seconds are bots.
const formToken = () => (C.ready() ? C.token('form', Math.floor(Date.now() / 1000)) : '');
function formAge(t) {
  const ts = C.checkToken('form', t, () => '');
  return ts === null ? null : Date.now() / 1000 - ts;
}

async function verifyTurnstile(tokenValue, ip) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret, response: String(tokenValue || ''), remoteip: ip || '' }),
    });
    return !!(await r.json()).success;
  } catch { return false; }
}

/* ---------------- Subscribers ---------------- */
const getSub = (id) => db.prepare('SELECT * FROM subscribers WHERE id = ?').get(id);
const saltFor = (id) => getSub(id)?.email_hash ?? null;
const manageUrl = (id) => `${siteUrl()}/email/manage?t=${C.token('manage', id, saltFor(id))}`;
const unsubUrl = (id) => `${siteUrl()}/email/unsubscribe?t=${C.token('manage', id, saltFor(id))}`;
const confirmUrl = (id) => `${siteUrl()}/email/confirm?t=${C.token('confirm', id, saltFor(id))}`;
const subFromToken = (purpose, t) => { const id = C.checkToken(purpose, t, saltFor); return id ? getSub(id) : null; };

function prefsFrom(input) {
  // "Only when the project is ready" is exclusive; if it is combined with the others, the others win.
  const daily = !!input.daily; const weekly = !!input.weekly; const book = !!input.book;
  return { daily: daily ? 1 : 0, weekly: weekly ? 1 : 0, book: book && !daily && !weekly ? 1 : 0 };
}
const anyPref = (p) => p.daily || p.weekly || p.book;

// Returns { ok } or { error }. Never reveals whether an address is already on the list.
async function subscribe(input) {
  if (!C.ready()) return { error: 'Sign-ups are not available right now.' };
  const email = C.normalizeEmail(input.email);
  if (email.length > 254 || !EMAIL_RE.test(email)) return { error: 'Please enter a valid email address.' };
  const domain = email.split('@')[1];
  if (DISPOSABLE.has(domain)) return { error: 'Please use a permanent email address.' };
  if (!(await domainAcceptsMail(domain))) return { error: 'That email domain does not appear to accept mail. Please check the address.' };
  const prefs = prefsFrom(input);
  if (!anyPref(prefs)) return { error: 'Please choose at least one option.' };

  const hash = C.emailHash(email);
  const existing = db.prepare('SELECT * FROM subscribers WHERE email_hash = ?').get(hash);
  const recently = (s) => s.last_mail_at && Date.now() - Date.parse(s.last_mail_at) < 10 * 60e3;
  if (!existing) {
    const r = db.prepare('INSERT INTO subscribers (email_enc, email_hash, daily, weekly, book, status, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(C.encryptEmail(email), hash, prefs.daily, prefs.weekly, prefs.book, 'pending', now());
    queueConfirm(Number(r.lastInsertRowid));
  } else if (existing.status === 'confirmed') {
    // Someone (maybe not the owner) entered a followed address: send the owner a link to manage it instead.
    if (!recently(existing)) queueManage(existing.id);
  } else {
    db.prepare("UPDATE subscribers SET daily=?, weekly=?, book=?, status='pending', unsubscribed_at=NULL WHERE id=?")
      .run(prefs.daily, prefs.weekly, prefs.book, existing.id);
    if (!recently(existing)) queueConfirm(existing.id);
  }
  return { ok: true };
}

function confirm(sub) {
  if (sub.status !== 'confirmed') db.prepare("UPDATE subscribers SET status='confirmed', confirmed_at=?, unsubscribed_at=NULL WHERE id=?").run(now(), sub.id);
}
function updatePrefs(sub, input) {
  const p = prefsFrom(input);
  if (!anyPref(p)) return { error: 'Choose at least one option, or unsubscribe below.' };
  db.prepare("UPDATE subscribers SET daily=?, weekly=?, book=?, status='confirmed', confirmed_at=COALESCE(confirmed_at, ?), unsubscribed_at=NULL WHERE id=?")
    .run(p.daily, p.weekly, p.book, now(), sub.id);
  return { ok: true };
}
function unsubscribe(sub) {
  db.prepare("UPDATE subscribers SET status='unsubscribed', unsubscribed_at=? WHERE id=?").run(now(), sub.id);
  db.prepare("UPDATE email_jobs SET status='skipped' WHERE subscriber_id=? AND status='queued' AND kind NOT IN ('manage','signin')").run(sub.id);
}

const abs = (u) => (u && u.startsWith('/') ? siteUrl() + u : u);
/* ---------------- Email templates ---------------- */
// Look and wording of the emails, editable on the admin "Email template" page.
const TPL_DEFAULTS = {
  font: 'serif', // 'serif' or 'sans'
  page_bg: '#141213', card_bg: '#211e20', header_bg: '#121011', header_text: '#f3ead9', stripe: '#8495a5',
  text: '#e6dccb', heading: '#efe6d4', link: '#b8c69a', label: '#a3b3c4', button_bg: '#5f6a52', button_text: '#fbf4e8',
  header_image: '', // shown in the header instead of the site name
  header_image_width: 320,
  daily_subject: 'New from {site}: {first}{more}',
  weekly_subject: '{site} this week: {count} new {posts}',
  daily_intro: 'Here is what was added today.',
  weekly_intro: 'Here is what was added this week.',
  show_images: true,
  excerpt_length: 400,
  label_video: 'Watch', label_article: 'Read the article', label_dispatch: 'View on the site',
  sign_off: '',
  footer_note: '',
};
const TPL_COLORS = ['page_bg', 'card_bg', 'header_bg', 'header_text', 'stripe', 'text', 'heading', 'link', 'label', 'button_bg', 'button_text'];
const TPL_TEXT = { daily_subject: 150, weekly_subject: 150, daily_intro: 600, weekly_intro: 600, label_video: 40, label_article: 40, label_dispatch: 40, sign_off: 1500, footer_note: 600 };
function cleanTemplate(input = {}) {
  const out = {};
  for (const k of TPL_COLORS) if (/^#[0-9a-f]{6}$/i.test(String(input[k] || ''))) out[k] = String(input[k]).toLowerCase();
  for (const [k, max] of Object.entries(TPL_TEXT)) if (typeof input[k] === 'string') out[k] = input[k].replace(/\r/g, '').slice(0, max);
  if (input.font === 'sans' || input.font === 'serif') out.font = input.font;
  if ('show_images' in input) out.show_images = !!input.show_images;
  if ('excerpt_length' in input) out.excerpt_length = Math.min(2000, Math.max(0, Math.round(Number(input.excerpt_length) || 0)));
  if ('header_image_width' in input) out.header_image_width = Math.min(560, Math.max(80, Math.round(Number(input.header_image_width) || 320)));
  if (typeof input.header_image === 'string') {
    const h = input.header_image.trim();
    out.header_image = /^\/(uploads|img)\/[\w./-]+$/.test(h) || /^https:\/\/[^\s"'<>]+$/.test(h) ? h : '';
  }
  return out;
}
let tplOverride = null; // used while rendering a preview of unsaved changes
const tpl = () => tplOverride || { ...TPL_DEFAULTS, ...cleanTemplate(getSetting('email_template', {}) || {}) };
function withTemplate(t, fn) {
  tplOverride = t ? { ...TPL_DEFAULTS, ...cleanTemplate(t) } : null;
  try { return fn(); } finally { tplOverride = null; }
}
// Adds a campaign tag to links back to the site (counted as "Email" visits; the tag is removed from the address on arrival).
function tagged(url, campaign) {
  if (!url || !url.startsWith(siteUrl())) return url;
  const u = new URL(url);
  u.searchParams.set('utm_source', 'email');
  u.searchParams.set('utm_campaign', campaign);
  return u.href;
}
const fmt = (str, vars) => String(str).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
// Plain text typed in the template boxes, as email paragraphs (blank lines start a new paragraph).
const paras = (str, style = 'margin:0 0 16px') => String(str || '').trim().split(/\n\s*\n/).filter(Boolean)
  .map((x) => `<p style="${style}">${esc(x).replace(/\n/g, '<br>')}</p>`).join('');

const FONT_SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "Helvetica, Arial, sans-serif";
const F = () => (tpl().font === 'sans' ? SANS : FONT_SERIF);
const button = (href, label) => { const t = tpl(); return `<a href="${esc(href)}" style="display:inline-block;background:${t.button_bg};color:${t.button_text};padding:13px 26px;border-radius:999px;text-decoration:none;font-family:${SANS};font-size:16px;font-weight:bold">${esc(label)}</a>`; };

function layout({ preheader = '', body, footer = true }) {
  const t = tpl();
  const title = esc(getSetting('site_title', 'Old World'));
  const postal = getSetting('email_postal_address', '');
  const head = t.header_image
    ? `<td align="center" style="background:${t.header_bg};padding:20px 30px"><img src="${esc(abs(images.variant(t.header_image, 'email')))}" alt="${title}" width="${t.header_image_width}" style="display:block;width:100%;max-width:${t.header_image_width}px;height:auto;border:0;color:${t.header_text};font-family:${F()};font-size:28px"></td>`
    : `<td style="background:${t.header_bg};padding:22px 30px;font-family:${F()};font-size:30px;color:${t.header_text};letter-spacing:.02em">${title}</td>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${title}</title></head>
<body style="margin:0;padding:0;background:${t.page_bg}">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${t.page_bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${t.card_bg};border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,.1)">
<tr>${head}</tr>
<tr><td style="height:4px;background:${t.stripe};font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:30px;font-family:${F()};font-size:17px;line-height:1.6;color:${t.text}">${body}</td></tr>
${footer ? `<tr><td style="padding:18px 30px 26px;border-top:1px solid rgba(255,255,255,.1);font-family:${SANS};font-size:12px;line-height:1.6;color:#a9a193">
${t.footer_note.trim() ? `${esc(t.footer_note.trim()).replace(/\n/g, '<br>')}<br><br>` : ''}You are receiving this because you chose to follow ${title} at <a href="${esc(siteUrl())}" style="color:${t.link}">${esc(siteUrl().replace(/^https?:\/\//, ''))}</a>.<br>
<a href="%%MANAGE_URL%%" style="color:${t.link}">Change what you receive</a> &nbsp;·&nbsp; <a href="%%UNSUB_URL%%" style="color:${t.link}">Unsubscribe</a>
${postal ? `<br>${esc(postal)}` : ''}</td></tr>` : ''}
</table></td></tr></table></body></html>`;
}
const textFooter = () => `\n\n—\nChange what you receive: %%MANAGE_URL%%\nUnsubscribe: %%UNSUB_URL%%${getSetting('email_postal_address', '') ? `\n${getSetting('email_postal_address')}` : ''}`;

const PREF_LABELS = { daily: 'Any day a new post is made', weekly: 'Weekly update', book: 'Only when the project is ready' };
const prefsList = (s) => ['daily', 'weekly', 'book'].filter((k) => s[k]).map((k) => PREF_LABELS[k]).join(', ');

function confirmMessage(sub) {
  const site = getSetting('site_title', 'Old World');
  const url = confirmUrl(sub.id);
  return {
    subject: `Confirm you want to follow ${site}`,
    html: layout({
      preheader: 'One click to confirm your sign-up.',
      footer: false,
      body: `<p style="margin:0 0 16px">Thank you for signing up to follow ${esc(site)}.</p>
<p style="margin:0 0 22px">Please confirm your email address. You chose: <strong>${esc(prefsList(sub))}</strong>.</p>
<p style="margin:0 0 26px">${button(url, 'Confirm my email')}</p>
<p style="margin:0;font-family:${SANS};font-size:13px;color:#a9a193">If you didn't sign up, ignore this email and nothing more will be sent. The link works for 7 days.</p>`,
    }),
    text: `Thank you for signing up to follow ${site}.\n\nConfirm your email address (you chose: ${prefsList(sub)}):\n${url}\n\nIf you didn't sign up, ignore this email and nothing more will be sent.`,
  };
}

function manageMessage(sub) {
  const site = getSetting('site_title', 'Old World');
  const url = manageUrl(sub.id);
  return {
    subject: `Your ${site} email settings`,
    html: layout({
      preheader: 'You are already following.',
      footer: false,
      body: `<p style="margin:0 0 16px">Someone (hopefully you) tried to sign this address up to follow ${esc(site)}. You're already following, so nothing has changed.</p>
<p style="margin:0 0 26px">${button(url, 'Change what you receive')}</p>
<p style="margin:0;font-family:${SANS};font-size:13px;color:#a9a193">If this wasn't you, you can ignore this email.</p>`,
    }),
    text: `You're already following ${site}, so nothing has changed.\n\nChange what you receive: ${url}`,
  };
}

function postImage(p) {
  if (p.type === 'video') return `https://i.ytimg.com/vi/${p.video_id}/hqdefault.jpg`;
  if (p.type === 'article') return abs(images.variant(p.cover_image, 'email'));
  const img = (p.images || [])[0];
  return img && !/\.svg$/i.test(img.src) ? abs(images.variant(img.src, 'email')) : '';
}

function digestMessage(list, kind) {
  const t = tpl();
  const site = getSetting('site_title', 'Old World');
  const labels = getSetting('type_labels', { video: 'Video', dispatch: 'Note', article: 'Article' });
  const first = list[0];
  const firstName = first.title || (first.type === 'dispatch' ? `a new ${labels.dispatch.toLowerCase()}` : labels[first.type]);
  const vars = { site, first: firstName, more: list.length > 1 ? ` and ${list.length - 1} more` : '', count: list.length, posts: list.length === 1 ? 'post' : 'posts' };
  const subject = fmt(kind === 'daily' ? t.daily_subject : t.weekly_subject, vars).replace(/\s+/g, ' ').trim() || `${site}: new posts`;
  const linkLabel = { video: t.label_video, article: t.label_article, dispatch: t.label_dispatch };
  // The weekly email tells the week in order: oldest new post first. (The daily email keeps newest first.)
  const ordered = kind === 'weekly'
    ? [...list].sort((x, y) => String(x.published_at).localeCompare(String(y.published_at)) || x.id - y.id)
    : list;
  const items = ordered.map((p) => {
    const url = tagged(`${siteUrl()}/post/${p.id}`, `${kind}-${new Date().toISOString().slice(0, 10)}`);
    const img = t.show_images ? postImage(p) : '';
    const raw = String((p.type === 'article' ? (p.subtitle || p.excerpt) : p.body) || '');
    const text = t.excerpt_length && raw ? (raw.length > t.excerpt_length ? `${raw.slice(0, t.excerpt_length).replace(/\s+\S*$/, '')}…` : raw) : '';
    return `<tr><td style="padding:0 0 30px">
<div style="font-family:${SANS};font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${t.label};margin:0 0 6px">${esc(labels[p.type])} · ${new Date(p.published_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}</div>
${p.title ? `<div style="font-family:${F()};font-size:23px;line-height:1.25;color:${t.heading};margin:0 0 8px"><a href="${esc(url)}" style="color:${t.heading};text-decoration:none">${esc(p.title)}</a></div>` : ''}
${text ? `<p style="margin:0 0 12px;white-space:pre-line">${esc(text)}</p>` : ''}
${img ? `<a href="${esc(url)}"><img src="${esc(img)}" alt="" width="540" style="width:100%;max-width:540px;height:auto;border-radius:8px;display:block;margin:0 0 12px"></a>` : ''}
${t.show_images && p.type === 'dispatch' && p.images?.length > 1 ? `<div style="font-family:${SANS};font-size:13px;color:#a9a193;margin:0 0 10px">+ ${p.images.length - 1} more image${p.images.length > 2 ? 's' : ''}</div>` : ''}
<a href="${esc(url)}" style="font-family:${SANS};font-size:15px;color:${t.link};font-weight:bold">${esc(linkLabel[p.type] || 'View on the site')} &rarr;</a>
</td></tr>`;
  }).join('');
  const intro = kind === 'daily' ? t.daily_intro : t.weekly_intro;
  return {
    subject,
    html: layout({ preheader: intro.split('\n')[0], body: `${paras(intro, 'margin:0 0 24px')}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}</table>${paras(t.sign_off)}` }),
    text: `${intro}\n\n${ordered.map((p) => `${labels[p.type]}: ${p.title || String(p.body || '').slice(0, 120)}\n${siteUrl()}/post/${p.id}`).join('\n\n')}${t.sign_off.trim() ? `\n\n${t.sign_off.trim()}` : ''}${textFooter()}`,
  };
}

// The editor's site colours (e.g. var(--rubric)) become real colours for email programs,
// using the colours chosen on the Colors page.
function resolveColors(html) {
  const { THEME_VARS } = require('./content');
  const saved = getSetting('theme_colors', {}) || {};
  const map = Object.fromEntries(THEME_VARS.map(([v, , , def]) => [v, /^#[0-9a-f]{6}$/i.test(saved[v] || '') ? saved[v] : def]));
  return html.replace(/var\((--[a-z0-9-]+)\)/gi, (m, v) => map[v] || '#d4907f');
}

// Announcement body from the rich editor, adapted for email clients.
function announcementMessage(subject, html) {
  const body = resolveColors(posts.cleanRich(html))
    .replace(/(src|href)="\//g, `$1="${siteUrl()}/`)
    .replace(/<img /g, '<img style="max-width:100%;height:auto;border-radius:6px" ')
    .replace(/<blockquote class="pullquote[^"]*"[^>]*>/g, `<blockquote style="margin:24px 0;padding:14px 0;border-top:2px solid ${tpl().stripe};border-bottom:2px solid ${tpl().stripe};font-style:italic;font-size:21px;color:${tpl().heading};text-align:center">`)
    .replace(/<h2>/g, `<h2 style="font-family:${F()};font-size:24px;color:${tpl().heading};margin:28px 0 10px">`)
    .replace(/<a href=/g, `<a style="color:${tpl().link}" href=`)
    .replace(/<p>/g, '<p style="margin:0 0 16px">');
  const camp = `announcement-${String(subject).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
  const linked = body.replace(/href="([^"]+)"/g, (m, href) => `href="${esc(tagged(href.replace(/&amp;/g, '&'), camp))}"`);
  return { subject, html: layout({ preheader: subject, body: linked }), text: `${posts.plain(html)}${textFooter()}` };
}

/* ---------------- Queue ---------------- */
function queue(kind, subscriberId, msg, refId = null, to = '') {
  db.prepare('INSERT INTO email_jobs (kind, subscriber_id, to_override, ref_id, subject, html, text, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(kind, subscriberId, to, refId, msg.subject, msg.html, msg.text, now());
}
function queueConfirm(id) {
  const sub = getSub(id);
  queue('confirm', id, confirmMessage(sub));
  db.prepare('UPDATE subscribers SET last_mail_at = ? WHERE id = ?').run(now(), id);
  kick();
}
/* ---------------- Sign-in links (accounts for commenting) ---------------- */
const SIGNIN_MINUTES = 60;
function signinUrl(id) {
  const ts = Math.floor(Date.now() / 1000);
  return `${siteUrl()}/email/signin?t=${C.token('signin', id, `${saltFor(id)}:${ts}`)}&ts=${ts}`;
}
function subFromSignin(t, ts) {
  const age = Date.now() / 1000 - Number(ts);
  if (!(age >= 0 && age < SIGNIN_MINUTES * 60)) return null;
  const id = C.checkToken('signin', t, (x) => { const salt = saltFor(x); return salt ? `${salt}:${Number(ts)}` : null; });
  return id ? getSub(id) : null;
}
function signinMessage(sub) {
  const site = getSetting('site_title', 'Old World');
  const url = signinUrl(sub.id);
  return {
    subject: `Sign in to ${site}`,
    html: layout({
      preheader: 'Your sign-in link.', footer: false,
      body: `<p style="margin:0 0 22px">Here is your link to sign in to ${esc(site)} so you can comment and like posts.</p>
<p style="margin:0 0 26px">${button(url, 'Sign in')}</p>
<p style="margin:0;font-family:${SANS};font-size:13px;color:#a9a193">The link works for ${SIGNIN_MINUTES} minutes. If you didn't ask for it, ignore this email.</p>`,
    }),
    text: `Sign in to ${site}: ${url}\n\nThe link works for ${SIGNIN_MINUTES} minutes. If you didn't ask for it, ignore this email.`,
  };
}
// Always answers the same way, so it never reveals who is signed up.
async function requestSignIn(input) {
  if (!C.ready()) return { error: 'Sign-in is not available right now.' };
  const email = C.normalizeEmail(input.email);
  if (email.length > 254 || !EMAIL_RE.test(email)) return { error: 'Please enter a valid email address.' };
  const sub = db.prepare('SELECT * FROM subscribers WHERE email_hash = ?').get(C.emailHash(email));
  // At most one sign-in email per minute per address (other emails don't count).
  const lastSignin = sub && db.prepare("SELECT created_at FROM email_jobs WHERE subscriber_id = ? AND kind = 'signin' ORDER BY id DESC LIMIT 1").get(sub.id);
  const recently = lastSignin && Date.now() - Date.parse(lastSignin.created_at) < 60e3;
  if (sub && !recently && !sub.banned) {
    if (sub.confirmed_at) {
      queue('signin', sub.id, signinMessage(sub));
      db.prepare('UPDATE subscribers SET last_mail_at = ? WHERE id = ?').run(now(), sub.id);
      kick();
    } else if (sub.status === 'pending') queueConfirm(sub.id);
  }
  return { ok: true };
}

function queueManage(id) {
  queue('manage', id, manageMessage(getSub(id)));
  db.prepare('UPDATE subscribers SET last_mail_at = ? WHERE id = ?').run(now(), id);
  kick();
}

const AUDIENCES = {
  all: "status='confirmed'",
  daily: "status='confirmed' AND daily=1",
  weekly: "status='confirmed' AND weekly=1",
  book: "status='confirmed' AND book=1",
};
const audienceCount = (a) => Number(db.prepare(`SELECT COUNT(*) AS n FROM subscribers WHERE ${AUDIENCES[a]}`).get().n);

function queueToAudience(kind, audience, msg, refId) {
  const ids = db.prepare(`SELECT id FROM subscribers WHERE ${AUDIENCES[audience]}`).all().map((r) => r.id);
  const ins = db.prepare('INSERT INTO email_jobs (kind, subscriber_id, ref_id, subject, html, text, created_at) VALUES (?,?,?,?,?,?,?)');
  const t = now();
  db.exec('BEGIN');
  try { for (const id of ids) ins.run(kind, id, refId, msg.subject, msg.html, msg.text, t); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  kick();
  return ids.length;
}

function sendAnnouncement({ subject, html, audience }) {
  if (!AUDIENCES[audience]) throw new Error('Unknown audience');
  const msg = announcementMessage(subject, html);
  const r = db.prepare('INSERT INTO announcements (subject, html, audience, created_at) VALUES (?,?,?,?)').run(subject, posts.cleanRich(html), audience, now());
  const id = Number(r.lastInsertRowid);
  const n = queueToAudience('announcement', audience, msg, id);
  db.prepare('UPDATE announcements SET recipients = ? WHERE id = ?').run(n, id);
  return n;
}

async function sendTest({ to, subject, html }) {
  const msg = html !== undefined ? announcementMessage(`[Test] ${subject}`, html) : {
    subject: `Test email from ${getSetting('site_title', 'Old World')}`,
    html: layout({ body: '<p style="margin:0">Email sending works. This is how messages from the site will look.</p>' }),
    text: 'Email sending works.',
  };
  // If the test address is a follower, use their real links; otherwise the links explain themselves.
  const sub = db.prepare('SELECT id FROM subscribers WHERE email_hash = ?').get(C.emailHash(C.normalizeEmail(to)));
  const id = sub ? sub.id : null;
  await mailer.send({ to, subject: msg.subject, html: fill(msg.html, id, true), text: fill(msg.text, id, true) });
}

// Admin "Email template" page: render an example with unsaved settings, or send one as a test.
function samplePosts(n) {
  let rows = db.prepare("SELECT * FROM posts WHERE status='published' AND is_demo=0 AND published_at <= ? ORDER BY published_at DESC, id DESC LIMIT ?").all(now(), n);
  if (!rows.length) rows = db.prepare("SELECT * FROM posts WHERE status='published' ORDER BY published_at DESC, id DESC LIMIT ?").all(n);
  return rows.map((r) => posts.hydrate(r, { full: false }));
}
const SAMPLE_ANNOUNCEMENT = '<p>This is how an announcement looks. Write these from <strong>Email &amp; announcements</strong>.</p><h2>A heading</h2><p>Paragraphs, <a href="/">links</a> and images use the colours chosen here.</p>';
function renderSample(template, kind) {
  return withTemplate(template, () => {
    let msg;
    if (kind === 'confirm') {
      const site = getSetting('site_title', 'Old World');
      msg = { subject: `Confirm you want to follow ${site}`, html: layout({ preheader: 'One click to confirm your sign-up.', footer: false,
        body: `<p style="margin:0 0 16px">Thank you for signing up to follow ${esc(site)}.</p><p style="margin:0 0 22px">Please confirm your email address. You chose: <strong>${esc(PREF_LABELS.weekly)}</strong>.</p><p style="margin:0 0 26px">${button(`${siteUrl()}/email/test-link`, 'Confirm my email')}</p><p style="margin:0;font-family:${SANS};font-size:13px;color:#a9a193">If you didn't sign up, ignore this email and nothing more will be sent. The link works for 7 days.</p>` }), text: '' };
    } else if (kind === 'announcement') {
      msg = announcementMessage('An announcement from the studio', SAMPLE_ANNOUNCEMENT);
    } else {
      const list = samplePosts(kind === 'weekly' ? 5 : 2);
      if (!list.length) return { subject: '(no posts yet)', html: layout({ body: '<p>Publish a post to see the update email.</p>' }), text: '' };
      msg = digestMessage(list, kind === 'weekly' ? 'weekly' : 'daily');
    }
    return { subject: msg.subject, html: fill(msg.html, null, true), text: fill(msg.text || '', null, true) };
  });
}
function saveTemplate(input) { setSetting('email_template', cleanTemplate(input)); return tpl(); }
async function sendSample({ to, template, kind }) {
  const msg = renderSample(template, kind);
  await mailer.send({ to, subject: `[Test] ${msg.subject}`, html: msg.html, text: msg.text || msg.subject });
}

function fill(s, id, test = false) {
  const fallback = test ? `${siteUrl()}/email/test-link` : `${siteUrl()}/#/page/privacy`;
  const m = id ? manageUrl(id) : fallback;
  const u = id ? unsubUrl(id) : fallback;
  return s.replaceAll('%%MANAGE_URL%%', m).replaceAll('%%UNSUB_URL%%', u);
}

let busy = false;
let kickTimer = null;
function kick() { clearTimeout(kickTimer); kickTimer = setTimeout(() => processQueue().catch((e) => console.error('Email queue:', e.message)), 500); }

async function processQueue() {
  if (busy || !mailer.configured() || !C.ready()) return;
  busy = true;
  try {
    const delay = 1000 / mailer.rate();
    for (;;) {
      const jobs = db.prepare("SELECT * FROM email_jobs WHERE status = 'queued' ORDER BY CASE kind WHEN 'confirm' THEN 0 WHEN 'manage' THEN 0 ELSE 1 END, id LIMIT 50").all();
      if (!jobs.length) break;
      for (const job of jobs) {
        let to = job.to_override;
        const sub = job.subscriber_id ? getSub(job.subscriber_id) : null;
        if (!to) {
          const needsConfirmed = ['daily', 'weekly', 'announcement'].includes(job.kind);
          if (!sub || (needsConfirmed && sub.status !== 'confirmed') || (job.kind === 'confirm' && sub.status !== 'pending')
            || (job.kind === 'signin' && (!sub.confirmed_at || sub.banned))) {
            db.prepare("UPDATE email_jobs SET status='skipped' WHERE id=?").run(job.id); continue;
          }
          to = C.decryptEmail(sub.email_enc);
          if (!to) { db.prepare("UPDATE email_jobs SET status='failed', error='Could not decrypt address' WHERE id=?").run(job.id); continue; }
        }
        const headers = {};
        if (sub && !['confirm', 'manage', 'signin'].includes(job.kind)) {
          headers['List-Unsubscribe'] = `<${unsubUrl(sub.id)}>`;
          headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }
        const replyTo = getSetting('email_reply_to', '');
        try {
          await mailer.send({
            to, subject: job.subject, html: fill(job.html, sub?.id), text: fill(job.text, sub?.id),
            headers: { ...headers, ...(replyTo ? { 'Reply-To': replyTo } : {}) },
          });
          db.prepare("UPDATE email_jobs SET status='sent', sent_at=?, attempts=attempts+1, error='' WHERE id=?").run(now(), job.id);
          if (sub) db.prepare('UPDATE subscribers SET last_mail_at=? WHERE id=?').run(now(), sub.id);
        } catch (e) {
          const failed = job.attempts + 1 >= 5;
          db.prepare('UPDATE email_jobs SET attempts=attempts+1, error=?, status=? WHERE id=?').run(String(e.message).slice(0, 300), failed ? 'failed' : 'queued', job.id);
          if (!failed) { busy = false; return; } // provider trouble: retry on the next tick
        }
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  } finally { busy = false; }
}

/* ---------------- Digests and housekeeping ---------------- */
function localParts(tz) {
  let f;
  try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }); }
  catch { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }); }
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

function pendingPosts(flag) {
  const cutoff = new Date(Date.now() - 14 * 864e5).toISOString();
  return db.prepare(`SELECT * FROM posts WHERE status='published' AND is_demo=0 AND ${flag}=0 AND published_at <= ? AND published_at >= ?
    ORDER BY published_at DESC, id DESC`).all(now(), cutoff);
}

function runDigests() {
  if (!C.ready()) return;
  const { date, hour, weekday } = localParts(getSetting('email_timezone', 'UTC'));
  const at = Number(getSetting('email_digest_hour', 18));
  if (hour >= at && getSetting('_email_last_daily') !== date) {
    setSetting('_email_last_daily', date);
    const rows = pendingPosts('emailed_daily');
    if (rows.length) {
      queueToAudience('daily', 'daily', digestMessage(rows.map((r) => posts.hydrate(r, { full: false })), 'daily'), null);
      const mark = db.prepare('UPDATE posts SET emailed_daily=1 WHERE id=?');
      rows.forEach((r) => mark.run(r.id));
    }
  }
  if (weekday === Number(getSetting('email_weekly_day', 5)) && hour >= at && getSetting('_email_last_weekly') !== date) {
    setSetting('_email_last_weekly', date);
    const rows = pendingPosts('emailed_weekly');
    if (rows.length) {
      queueToAudience('weekly', 'weekly', digestMessage(rows.map((r) => posts.hydrate(r, { full: false })), 'weekly'), null);
      const mark = db.prepare('UPDATE posts SET emailed_weekly=1 WHERE id=?');
      rows.forEach((r) => mark.run(r.id));
    }
  }
  if (getSetting('_email_last_cleanup') !== date) {
    setSetting('_email_last_cleanup', date);
    try { require('./analytics').cleanup(); require('./security').cleanup(); } catch (e) { console.error('Clean-up:', e.message); }
    const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
    db.prepare("DELETE FROM email_jobs WHERE subscriber_id IN (SELECT id FROM subscribers WHERE status='pending' AND created_at < ?)").run(weekAgo);
    db.prepare("DELETE FROM subscribers WHERE status='pending' AND created_at < ?").run(weekAgo);
    db.prepare("UPDATE email_jobs SET html='', text='' WHERE status != 'queued' AND created_at < ?").run(new Date(Date.now() - 30 * 864e5).toISOString());
  }
}

function start() {
  const tick = () => { try { runDigests(); } catch (e) { console.error('Digest:', e.message); } processQueue().catch((e) => console.error('Email queue:', e.message)); };
  setTimeout(tick, 5000);
  setInterval(tick, 60e3);
  if (!C.ready()) console.warn('EMAIL_KEY is not set: follower sign-ups are disabled.');
  if (!mailer.configured()) console.warn('SMTP is not configured: follower emails will wait in the queue until it is.');
}

/* ---------------- Admin helpers ---------------- */
function listSubscribers() {
  return db.prepare('SELECT * FROM subscribers ORDER BY id DESC').all().map((s) => ({
    id: s.id, email: C.decryptEmail(s.email_enc) || '(cannot decrypt — wrong EMAIL_KEY?)', daily: !!s.daily, weekly: !!s.weekly, book: !!s.book,
    status: s.status, created_at: s.created_at, confirmed_at: s.confirmed_at, unsubscribed_at: s.unsubscribed_at,
    name: s.display_name || '', banned: !!s.banned,
  }));
}
function deleteSubscriber(id) {
  db.prepare('DELETE FROM email_jobs WHERE subscriber_id = ?').run(id);
  db.prepare('DELETE FROM subscribers WHERE id = ?').run(id);
}
function status() {
  const q = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM email_jobs GROUP BY status').all().map((r) => [r.status, Number(r.n)]));
  const lastError = db.prepare("SELECT error, created_at FROM email_jobs WHERE error != '' ORDER BY id DESC LIMIT 1").get();
  return {
    smtp: mailer.configured(), keyReady: C.ready(), turnstile: !!(process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY),
    publicUrl: !!config.publicUrl, queue: q, lastError: lastError || null,
    audiences: Object.fromEntries(Object.keys(AUDIENCES).map((a) => [a, audienceCount(a)])),
    lastDaily: getSetting('_email_last_daily', null), lastWeekly: getSetting('_email_last_weekly', null),
  };
}
function listAnnouncements() {
  return db.prepare(`SELECT a.id, a.subject, a.audience, a.recipients, a.created_at,
    (SELECT COUNT(*) FROM email_jobs j WHERE j.kind='announcement' AND j.ref_id=a.id AND j.status='sent') AS sent,
    (SELECT COUNT(*) FROM email_jobs j WHERE j.kind='announcement' AND j.ref_id=a.id AND j.status='failed') AS failed
    FROM announcements a ORDER BY a.id DESC LIMIT 100`).all();
}

module.exports = {
  requestSignIn, subFromSignin, manageToken: (id) => C.token('manage', id, saltFor(id)),
  subscribe, confirm, updatePrefs, unsubscribe, subFromToken, manageUrl, prefsList, PREF_LABELS,
  renderSample, saveTemplate, sendSample, tpl, TPL_DEFAULTS, announcementMessage, layout,
  formToken, formAge, rateLimited, verifyTurnstile, start, processQueue,
  listSubscribers, deleteSubscriber, status, sendAnnouncement, sendTest, listAnnouncements, audienceCount, siteUrl, esc,
};
