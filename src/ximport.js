// Import a public post from X (Twitter): its text and full-resolution images.
// Uses the public data behind X's own embedded-post widget (no X account or API key needed).
// If X changes that data, importing stops working until this file is updated; posting by hand still works.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');
const images = require('./images');

const API = 'https://cdn.syndication.twimg.com/tweet-result';
const IMAGE_HOST = 'pbs.twimg.com';
const MAX_IMAGES = 12;
const MAX_BYTES = 25 * 1024 * 1024;

// Accepts x.com / twitter.com / mobile links, with or without extra path or query, or a bare post ID.
function postId(input) {
  const s = String(input || '').trim();
  if (/^\d{5,25}$/.test(s)) return s;
  const m = s.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter)\.com\/(?:[\w]{1,15}|i(?:\/web)?)\/status(?:es)?\/(\d{5,25})/i);
  return m ? m[1] : null;
}

// The embed endpoint expects a token derived from the post ID (same formula as X's own widget).
const token = (id) => ((Number(id) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '');

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// Turns the embed data into clean text and a list of image URLs.
function parse(t) {
  if (!t || t.__typename === 'TweetTombstone' || !t.text) return { error: 'That post is not available. It may be private, deleted or age-restricted.' };
  const chars = Array.from(t.text); // indices count characters, not bytes
  const [start, end] = Array.isArray(t.display_text_range) ? t.display_text_range : [0, chars.length];
  const ent = t.entities || {};
  // Replace shortened links with their real addresses, and drop links that only point at the attached media.
  const swaps = [];
  for (const u of ent.urls || []) swaps.push({ i: u.indices, text: u.expanded_url || u.display_url || '' });
  for (const m of ent.media || []) swaps.push({ i: m.indices, text: '' });
  let text = '';
  let pos = start;
  for (const sw of swaps.filter((x) => x.i && x.i[0] >= start).sort((a, b) => a.i[0] - b.i[0])) {
    if (sw.i[0] < pos) continue;
    text += chars.slice(pos, Math.min(sw.i[0], end)).join('');
    if (sw.i[0] < end) text += sw.text;
    pos = Math.max(pos, sw.i[1]);
  }
  if (pos < end) text += chars.slice(pos, end).join('');
  text = decode(text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  const media = Array.isArray(t.mediaDetails) ? t.mediaDetails : [];
  const pics = media.map((m) => ({ url: m.media_url_https, alt: m.ext_alt_text || '', video: m.type !== 'photo' }))
    .filter((m) => m.url && new URL(m.url).hostname === IMAGE_HOST);
  return {
    text,
    pics: pics.slice(0, MAX_IMAGES),
    extraImages: Math.max(0, pics.length - MAX_IMAGES),
    hasVideo: pics.some((p) => p.video),
    maybeTruncated: !!t.note_tweet || /…$/.test(t.text),
    author: t.user ? t.user.screen_name : '',
    created_at: t.created_at || null,
  };
}

async function download(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== IMAGE_HOST) throw new Error('Unexpected image address');
  u.searchParams.set('name', 'orig'); // full resolution
  const res = await fetch(u, { redirect: 'error' });
  if (!res.ok) throw new Error(`Image download failed (${res.status})`);
  const type = res.headers.get('content-type') || '';
  const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[type.split(';')[0]];
  if (!ext) throw new Error('Not an image');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('Image is too large');
  const file = path.join(config.uploadDir, `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  fs.writeFileSync(file, buf);
  return images.processUpload(file);
}

async function importPost(input) {
  const id = postId(input);
  if (!id) return { error: 'Paste the link to a post on X, for example https://x.com/yourname/status/1234567890.' };
  let data;
  try {
    const res = await fetch(`${API}?id=${id}&token=${token(id)}&lang=en`, { headers: { Accept: 'application/json' } });
    if (res.status === 404) return { error: 'That post could not be found. Check the link, and that the post is public.' };
    if (!res.ok) return { error: `X did not return the post (status ${res.status}). Try again in a moment.` };
    data = await res.json();
  } catch {
    return { error: 'Could not reach X. Try again in a moment.' };
  }
  const p = parse(data);
  if (p.error) return p;
  const out = [];
  const failed = [];
  for (const pic of p.pics) {
    try { out.push({ src: await download(pic.url), alt: pic.alt }); } catch (e) { failed.push(e.message); }
  }
  const notes = [];
  if (p.hasVideo) notes.push('Videos and GIFs were imported as their preview image.');
  if (p.extraImages) notes.push(`Only the first ${MAX_IMAGES} images were imported.`);
  if (failed.length) notes.push(`${failed.length} image${failed.length > 1 ? 's' : ''} could not be downloaded.`);
  if (p.maybeTruncated) notes.push('This is a long post: X may have shortened it, so check the end of the text.');
  return { ok: true, text: p.text, images: out, notes, source: `https://x.com/${p.author || 'i'}/status/${id}`, created_at: p.created_at };
}

module.exports = { importPost, postId, parse, token };
