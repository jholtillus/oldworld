const sanitizeHtml = require('sanitize-html');
const { db, now } = require('./db');

const TYPES = ['video', 'dispatch', 'article'];
const DISPATCH_MAX = 300;
const DISPATCH_MAX_IMAGES = 12;

function youtubeId(url) {
  if (!url) return '';
  const s = String(url).trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1, 12);
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v').slice(0, 11);
      const m = u.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      if (m) return m[1];
    }
  } catch { /* fall through */ }
  return '';
}

// Allowlist for rich text produced by the admin editor.
const RICH_OPTIONS = {
  allowedTags: [
    'p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'a', 'span',
    'ul', 'ol', 'li', 'blockquote', 'hr', 'figure', 'figcaption', 'img', 'div', 'aside', 'iframe', 'code', 'pre',
  ],
  allowedAttributes: {
    '*': ['class', 'style', 'data-type', 'data-count', 'data-layout', 'data-align', 'data-youtube-video'],
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'title', 'loading'],
  },
  allowedStyles: { '*': {
    'text-align': [/^(left|right|center|justify)$/],
    color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\)$/i, /^var\(--[a-z0-9-]{1,30}\)$/i],
  } },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'youtube.com', 'youtube-nocookie.com'],
  transformTags: {
    a: (tag, attribs) => ({ tagName: 'a', attribs: { ...attribs, rel: 'noopener noreferrer' } }),
  },
};
const cleanRich = (html) => sanitizeHtml(String(html || ''), RICH_OPTIONS);
const plain = (html) => sanitizeHtml(String(html || ''), { allowedTags: [], allowedAttributes: {} })
  .replace(/\s+/g, ' ').trim();

function makeExcerpt(html, len = 260) {
  // Leave out pull quotes and captions, and keep block boundaries as spaces.
  const body = String(html || '')
    .replace(/<blockquote class="pullquote[\s\S]*?<\/blockquote>/g, ' ')
    .replace(/<figcaption[\s\S]*?<\/figcaption>/g, ' ')
    .replace(/<\/(p|h\d|li|blockquote|div|aside)>/g, ' $&');
  const t = plain(body);
  if (t.length <= len) return t;
  return t.slice(0, t.lastIndexOf(' ', len)) + '…';
}

const safeUrl = (u) => {
  const s = String(u || '').trim();
  return /^(https?:\/\/|\/)/.test(s) && !s.startsWith('//') ? s : '';
};

function normalizeImages(list) {
  if (!Array.isArray(list)) return [];
  return list.map((i) => ({ src: safeUrl(i && i.src), alt: String((i && i.alt) || '').slice(0, 500) }))
    .filter((i) => i.src).slice(0, DISPATCH_MAX_IMAGES);
}

// Validate and normalise an incoming post payload. Returns { post } or { error }.
function validate(input) {
  const type = input.type;
  if (!TYPES.includes(type)) return { error: 'Unknown post type' };
  const p = {
    type,
    title: String(input.title || '').trim().slice(0, 300),
    subtitle: String(input.subtitle || '').trim().slice(0, 500),
    body: '', excerpt: '', video_url: '', video_id: '', images: '[]', cover_image: '',
    status: input.status === 'draft' ? 'draft' : 'published',
    published_at: input.published_at && !isNaN(Date.parse(input.published_at))
      ? new Date(input.published_at).toISOString() : now(),
  };
  if (type === 'video') {
    p.video_url = String(input.video_url || '').trim();
    p.video_id = youtubeId(p.video_url);
    if (!p.video_id) return { error: 'That does not look like a YouTube link.' };
    if (!p.title) return { error: 'A title is required.' };
    p.body = String(input.body || '').trim().slice(0, 2000); // optional caption
  } else if (type === 'dispatch') {
    p.body = String(input.body || '').replace(/\r\n/g, '\n').trim();
    if ([...p.body].length > DISPATCH_MAX) return { error: `Text is limited to ${DISPATCH_MAX} characters.` };
    const imgs = normalizeImages(input.images);
    if (!p.body && !imgs.length) return { error: 'Add some text or at least one image.' };
    p.images = JSON.stringify(imgs);
  } else {
    if (!p.title) return { error: 'A title is required.' };
    p.body = cleanRich(input.body);
    p.cover_image = safeUrl(input.cover_image);
    p.excerpt = String(input.excerpt || '').trim().slice(0, 600) || makeExcerpt(p.body);
  }
  return { post: p };
}

function hydrate(row, { full = true } = {}) {
  if (!row) return null;
  const out = {
    id: row.id, type: row.type, title: row.title, subtitle: row.subtitle,
    published_at: row.published_at, status: row.status, is_demo: !!row.is_demo,
  };
  if (row.type === 'video') Object.assign(out, { video_id: row.video_id, video_url: row.video_url, body: row.body });
  if (row.type === 'dispatch') Object.assign(out, { body: row.body, images: JSON.parse(row.images || '[]') });
  if (row.type === 'article') {
    Object.assign(out, { cover_image: row.cover_image, excerpt: row.excerpt });
    if (full) out.body = row.body;
  }
  return out;
}

function insert(p, extra = {}) {
  const t = now();
  const r = db.prepare(`INSERT INTO posts (type,title,subtitle,body,excerpt,video_url,video_id,images,cover_image,status,is_demo,published_at,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    p.type, p.title, p.subtitle, p.body, p.excerpt, p.video_url, p.video_id, p.images, p.cover_image,
    p.status, extra.is_demo ? 1 : 0, p.published_at, t, t);
  return Number(r.lastInsertRowid);
}

function update(id, p) {
  db.prepare(`UPDATE posts SET type=?,title=?,subtitle=?,body=?,excerpt=?,video_url=?,video_id=?,images=?,cover_image=?,status=?,published_at=?,updated_at=? WHERE id=?`)
    .run(p.type, p.title, p.subtitle, p.body, p.excerpt, p.video_url, p.video_id, p.images, p.cover_image,
      p.status, p.published_at, now(), id);
}

function typeFilter(types) {
  const list = String(types || '').split(',').filter((t) => TYPES.includes(t));
  return list.length ? list : TYPES;
}

// Public feed query. Cursor = "<published_at>|<id>" of the last post seen.
function feed({ types, before, until, limit = 12 }) {
  const list = typeFilter(types);
  const params = [...list];
  let where = `status='published' AND type IN (${list.map(() => '?').join(',')})`;
  if (before) {
    const [ts, id] = String(before).split('|');
    where += ' AND (published_at < ? OR (published_at = ? AND id < ?))';
    params.push(ts, ts, Number(id) || 0);
  }
  limit = Math.min(Math.max(Number(limit) || 12, 1), 50);
  let rows;
  if (until && !isNaN(Date.parse(until))) {
    // Everything down to `until`, then one more page beyond it (used by the timeline to jump).
    const head = db.prepare(`SELECT * FROM posts WHERE ${where} AND published_at >= ? ORDER BY published_at DESC, id DESC`)
      .all(...params, new Date(until).toISOString());
    const tail = db.prepare(`SELECT * FROM posts WHERE ${where} AND published_at < ? ORDER BY published_at DESC, id DESC LIMIT ?`)
      .all(...params, new Date(until).toISOString(), limit);
    rows = head.concat(tail);
  } else {
    rows = db.prepare(`SELECT * FROM posts WHERE ${where} ORDER BY published_at DESC, id DESC LIMIT ?`).all(...params, limit + 1);
  }
  let more;
  if (until) {
    const last = rows[rows.length - 1];
    more = !!last && !!db.prepare(`SELECT 1 FROM posts WHERE status='published' AND type IN (${list.map(() => '?').join(',')})
      AND (published_at < ? OR (published_at = ? AND id < ?)) LIMIT 1`).get(...list, last.published_at, last.published_at, last.id);
  } else {
    more = rows.length > limit;
    rows = rows.slice(0, limit);
  }
  const last = rows[rows.length - 1];
  return {
    posts: rows.map((r) => hydrate(r, { full: false })),
    next: more && last ? `${last.published_at}|${last.id}` : null,
  };
}

// Month buckets for the timeline scrubber.
function timeline(types) {
  const list = typeFilter(types);
  return db.prepare(`SELECT substr(published_at,1,7) AS month, COUNT(*) AS count FROM posts
    WHERE status='published' AND type IN (${list.map(() => '?').join(',')})
    GROUP BY month ORDER BY month DESC`).all(...list).map((r) => ({ month: r.month, count: Number(r.count) }));
}

module.exports = {
  TYPES, DISPATCH_MAX, DISPATCH_MAX_IMAGES, youtubeId, validate, hydrate, insert, update, feed, timeline,
  cleanRich, plain, makeExcerpt,
};
