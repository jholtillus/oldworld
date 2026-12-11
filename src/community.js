// Community: member accounts (via confirmed email), comments, likes, the community feed,
// moderation and the public edit log for posts.
const { db, now, getSetting } = require('./db');
const C = require('./crypto');
const config = require('./config');

/* ---------------- Member sessions ---------------- */
// A member is a confirmed follower (subscriber). Their browser carries a signed cookie;
// signing out everywhere or banning bumps session_v, which invalidates old cookies.
const COOKIE = 'ow_member';
const DAYS = 180;
const getSub = (id) => db.prepare('SELECT * FROM subscribers WHERE id = ?').get(id);
const sessionSalt = (id) => { const s = getSub(id); return s ? `${s.email_hash}:${s.session_v}` : null; };

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
function currentMember(req) {
  if (req._member !== undefined) return req._member;
  const id = C.checkToken('member', readCookie(req, COOKIE), sessionSalt);
  const s = id ? getSub(id) : null;
  req._member = s && s.confirmed_at && !s.banned ? s : null;
  return req._member;
}
function signIn(res, id) {
  res.cookie(COOKIE, C.token('member', id, sessionSalt(id)), {
    httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: DAYS * 864e5, path: '/',
  });
}
function signOut(res) { res.clearCookie(COOKIE, { path: '/' }); }

function setName(member, name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (clean.length < 2) return { error: 'Please choose a name of at least 2 characters.' };
  if (/https?:|www\.|@/i.test(clean)) return { error: 'Names cannot contain links or email addresses.' };
  db.prepare('UPDATE subscribers SET display_name = ? WHERE id = ?').run(clean, member.id);
  return { ok: true, name: clean };
}

/* ---------------- Reading ---------------- */
const author = () => ({ name: getSetting('author_name') || getSetting('site_title', 'Old World'), avatar: getSetting('author_avatar') || '/img/avatar-default.png' });

function shape(row, viewer) {
  const isAuthor = row.member_id === null;
  const a = isAuthor ? author() : null;
  return {
    id: row.id, post_id: row.post_id, parent_id: row.parent_id,
    author: isAuthor ? a.name : (row.display_name || 'Reader'),
    avatar: isAuthor ? a.avatar : null,
    is_author: isAuthor, member_id: row.member_id,
    body: row.body, created_at: row.created_at, edited_at: row.edited_at,
    status: row.status, pinned: !!row.pinned,
    likes: Number(row.likes || 0), liked: !!row.liked, author_liked: !!row.author_liked,
    replies: Number(row.replies || 0),
    mine: !!viewer && ((viewer.admin && isAuthor) || (viewer.member && viewer.member.id === row.member_id)),
    post_title: row.post_title ?? null, post_type: row.post_type ?? null,
    parent_author: row.parent_author ?? null,
    ...(viewer && viewer.admin ? { reports: row.reports } : {}),
  };
}

function baseSelect(viewerId) {
  return `SELECT c.*, s.display_name,
    (SELECT COUNT(*) FROM likes l WHERE l.target='comment' AND l.target_id=c.id) AS likes,
    (SELECT COUNT(*) FROM likes l WHERE l.target='comment' AND l.target_id=c.id AND l.member_id=${Number(viewerId)}) AS liked,
    (SELECT COUNT(*) FROM likes l WHERE l.target='comment' AND l.target_id=c.id AND l.member_id=0) AS author_liked,
    (SELECT COUNT(*) FROM comments r WHERE r.parent_id=c.id AND r.status='visible') AS replies,
    p.title AS post_title, p.type AS post_type,
    (SELECT COALESCE(ps.display_name, '') FROM comments pc LEFT JOIN subscribers ps ON ps.id = pc.member_id WHERE pc.id = c.parent_id) AS parent_author
    FROM comments c LEFT JOIN subscribers s ON s.id = c.member_id LEFT JOIN posts p ON p.id = c.post_id`;
}
// Who is looking: admins see hidden/pending; members see their own pending comments.
const viewerKey = (v) => (v.admin ? 0 : v.member ? v.member.id : -1);
function visibleClause(v) {
  if (v.admin) return '1';
  if (v.member) return `c.status = 'visible' OR (c.status = 'pending' AND c.member_id = ${Number(v.member.id)})`;
  return "c.status = 'visible'";
}

// All comments on a post (or one community thread), as a flat list the client nests by parent_id.
function thread({ postId = null, rootId = null }, v) {
  const where = postId !== null ? 'c.post_id = ?' : '(c.id = ? OR c.parent_id = ? OR c.parent_id IN (SELECT id FROM comments WHERE parent_id = ?))';
  const args = postId !== null ? [postId] : [rootId, rootId, rootId];
  return db.prepare(`${baseSelect(viewerKey(v))} WHERE ${where} AND (${visibleClause(v)})
    ORDER BY c.pinned DESC, c.created_at ASC, c.id ASC`).all(...args).map((r) => shape(r, v));
}

// Community feed: every comment by readers (not the author), newest first; pinned first on the first page.
function communityFeed({ before, limit = 15 }, v) {
  limit = Math.min(Math.max(Number(limit) || 15, 1), 40);
  const params = [];
  let where = `c.member_id IS NOT NULL AND (${visibleClause(v)})`;
  if (before) {
    const [ts, id] = String(before).split('|');
    where += ' AND c.pinned = 0 AND (c.created_at < ? OR (c.created_at = ? AND c.id < ?))';
    params.push(ts, ts, Number(id) || 0);
  }
  const rows = db.prepare(`${baseSelect(viewerKey(v))} WHERE ${where}
    ORDER BY ${before ? '' : 'c.pinned DESC,'} c.created_at DESC, c.id DESC LIMIT ?`).all(...params, limit + 1);
  const more = rows.length > limit;
  const list = rows.slice(0, limit);
  const last = [...list].reverse().find((r) => !r.pinned);
  return { comments: list.map((r) => shape(r, v)), next: more && last ? `${last.created_at}|${last.id}` : null };
}

// Months with community posts, newest first (for the timeline beside the Community feed).
function communityTimeline(v) {
  return db.prepare(`SELECT substr(c.created_at, 1, 7) AS month, COUNT(*) AS count FROM comments c
    WHERE c.member_id IS NOT NULL AND (${visibleClause(v)}) GROUP BY month ORDER BY month DESC`).all()
    .map((r) => ({ month: r.month, count: Number(r.count) }));
}

/* ---------------- Writing ---------------- */
const recent = new Map();
function tooFast(memberId) {
  const t = Date.now();
  const list = (recent.get(memberId) || []).filter((x) => t - x < 864e5);
  if (list.length && t - list[list.length - 1] < 8000) return 'Please wait a few seconds before posting again.';
  if (list.length >= 60) return 'You have reached today’s comment limit.';
  list.push(t); recent.set(memberId, list);
  return null;
}

// Per-person limit on likes so one account can't flood the site (the author is exempt).
const rateLog = new Map();
function likesTooFast(kind, id, perMinute, perHour) {
  const now = Date.now();
  const key = `${kind}:${id}`;
  const list = (rateLog.get(key) || []).filter((t) => now - t < 3600e3);
  if (list.filter((t) => now - t < 60e3).length >= perMinute || list.length >= perHour) { rateLog.set(key, list); return true; }
  list.push(now); rateLog.set(key, list);
  if (rateLog.size > 20000) rateLog.clear();
  return false;
}

function addComment({ postId = null, parentId = null, body }, v) {
  if (!getSetting('comments_enabled', true) && !v.admin) return { error: 'Comments are closed right now.' };
  if (!v.admin && !v.member) return { error: 'You must sign up to comment.', needsAccount: true };
  if (v.member && !v.member.display_name) return { error: 'Choose a name first.', needsName: true };
  const text = String(body || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return { error: 'Write something first.' };
  if ([...text].length > 2000) return { error: 'Comments are limited to 2,000 characters.' };
  if (parentId) {
    const parent = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(parentId));
    if (!parent || (parent.status !== 'visible' && !v.admin)) return { error: 'That comment is no longer available.' };
    postId = parent.post_id;
  } else if (postId !== null) {
    if (!db.prepare("SELECT 1 FROM posts WHERE id = ? AND status = 'published'").get(Number(postId))) return { error: 'Post not found.' };
  }
  if (v.member) { const slow = tooFast(v.member.id); if (slow) return { error: slow }; }
  const status = !v.admin && getSetting('comments_require_approval', false) ? 'pending' : 'visible';
  const r = db.prepare('INSERT INTO comments (post_id, parent_id, member_id, body, status, created_at) VALUES (?,?,?,?,?,?)')
    .run(postId === null ? null : Number(postId), parentId ? Number(parentId) : null, v.admin ? null : v.member.id, text, status, now());
  const id = Number(r.lastInsertRowid);
  return { ok: true, pending: status === 'pending', comment: shape(db.prepare(`${baseSelect(viewerKey(v))} WHERE c.id = ?`).get(id), v) };
}

function deleteComment(id, v) {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(id));
  if (!c) return { error: 'Not found.' };
  if (!v.admin && !(v.member && c.member_id === v.member.id)) return { error: 'Not allowed.' };
  const ids = [c.id, ...db.prepare('SELECT id FROM comments WHERE parent_id = ?').all(c.id).map((r) => r.id)];
  for (const x of ids) {
    db.prepare("DELETE FROM likes WHERE target = 'comment' AND target_id = ?").run(x);
    db.prepare('DELETE FROM comments WHERE parent_id = ?').run(x);
    db.prepare('DELETE FROM comments WHERE id = ?').run(x);
  }
  return { ok: true };
}

function toggleLike(target, id, v) {
  if (!v.admin && !v.member) return { error: 'You must sign up to like posts and comments.', needsAccount: true };
  if (!v.admin && likesTooFast('like', v.member.id, 60, 600)) return { error: 'Too many likes at once. Please wait a minute.' };
  const table = target === 'post' ? 'posts' : 'comments';
  if (!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(Number(id))) return { error: 'Not found.' };
  const who = v.admin ? 0 : v.member.id;
  const had = db.prepare('SELECT 1 FROM likes WHERE member_id=? AND target=? AND target_id=?').get(who, target, Number(id));
  if (had) db.prepare('DELETE FROM likes WHERE member_id=? AND target=? AND target_id=?').run(who, target, Number(id));
  else db.prepare('INSERT INTO likes (member_id, target, target_id, created_at) VALUES (?,?,?,?)').run(who, target, Number(id), now());
  const count = Number(db.prepare('SELECT COUNT(*) AS n FROM likes WHERE target=? AND target_id=?').get(target, Number(id)).n);
  return { ok: true, liked: !had, likes: count };
}

const reported = new Set();
function report(id, v) {
  if (!v.member && !v.admin) return { error: 'You must sign up to report comments.', needsAccount: true };
  const key = `${v.member ? v.member.id : 'a'}:${id}`;
  if (!reported.has(key)) { reported.add(key); db.prepare('UPDATE comments SET reports = reports + 1 WHERE id = ?').run(Number(id)); }
  return { ok: true };
}

/* ---------------- Moderation (admin) ---------------- */
function moderate(id, { status, pinned }) {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(id));
  if (!c) return { error: 'Not found.' };
  if (status && ['visible', 'hidden', 'pending'].includes(status)) {
    db.prepare('UPDATE comments SET status = ? WHERE id = ?').run(status, c.id);
    if (status === 'visible') db.prepare('UPDATE comments SET reports = 0 WHERE id = ?').run(c.id);
  }
  if (pinned !== undefined) db.prepare('UPDATE comments SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, c.id);
  return { ok: true };
}
function adminList(filter) {
  const where = { none: '0', pending: "c.status = 'pending'", hidden: "c.status = 'hidden'", reported: "c.reports > 0 AND c.status != 'hidden'", pinned: 'c.pinned = 1' }[filter] || '1';
  return db.prepare(`${baseSelect(0)} WHERE ${where} ORDER BY c.created_at DESC, c.id DESC LIMIT 500`).all().map((r) => shape(r, { admin: true }));
}
function counts() {
  const q = (w) => Number(db.prepare(`SELECT COUNT(*) AS n FROM comments WHERE ${w}`).get().n);
  return { all: q('1'), pending: q("status='pending'"), hidden: q("status='hidden'"), reported: q("reports > 0 AND status != 'hidden'"), pinned: q('pinned = 1') };
}
function setBanned(memberId, banned) {
  db.prepare('UPDATE subscribers SET banned = ?, session_v = session_v + 1 WHERE id = ?').run(banned ? 1 : 0, Number(memberId));
  if (banned) db.prepare("UPDATE comments SET status = 'hidden' WHERE member_id = ?").run(Number(memberId));
}

/* ---------------- Post stats and edit log ---------------- */
function postStats(ids, v) {
  if (!ids.length) return {};
  const viewer = viewerKey(v);
  const q = ids.map(() => '?').join(',');
  const out = Object.fromEntries(ids.map((id) => [id, { likes: 0, liked: false, comments: 0, edited: false }]));
  for (const r of db.prepare(`SELECT target_id, COUNT(*) AS n, SUM(member_id = ?) AS mine FROM likes WHERE target='post' AND target_id IN (${q}) GROUP BY target_id`).all(viewer, ...ids)) {
    out[r.target_id].likes = Number(r.n); out[r.target_id].liked = Number(r.mine) > 0;
  }
  for (const r of db.prepare(`SELECT post_id, COUNT(*) AS n FROM comments WHERE status='visible' AND post_id IN (${q}) GROUP BY post_id`).all(...ids)) out[r.post_id].comments = Number(r.n);
  for (const r of db.prepare(`SELECT DISTINCT post_id FROM post_edits WHERE post_id IN (${q})`).all(...ids)) out[r.post_id].edited = true;
  return out;
}

const EDIT_FIELDS = { title: 'title', subtitle: 'standfirst', body: 'text', images: 'images', video_url: 'video', cover_image: 'cover image', excerpt: 'excerpt' };
function logEdit(before, after, note) {
  const wasLive = before.status === 'published' && Date.parse(before.published_at) <= Date.now();
  if (!wasLive) return;
  const changed = Object.keys(EDIT_FIELDS).filter((f) => String(before[f] ?? '') !== String(after[f] ?? ''));
  const cleanNote = String(note || '').trim().slice(0, 300);
  if (!changed.length && !cleanNote) return;
  db.prepare('INSERT INTO post_edits (post_id, changes, note, created_at) VALUES (?,?,?,?)')
    .run(before.id, changed.map((f) => EDIT_FIELDS[f]).join(', '), cleanNote, now());
}
const editLog = (postId) => db.prepare('SELECT changes, note, created_at FROM post_edits WHERE post_id = ? ORDER BY id ASC').all(postId);

function deletePostData(postId) {
  const ids = db.prepare('SELECT id FROM comments WHERE post_id = ?').all(postId).map((r) => r.id);
  for (const id of ids) db.prepare("DELETE FROM likes WHERE target='comment' AND target_id=?").run(id);
  db.prepare('DELETE FROM comments WHERE post_id = ?').run(postId);
  db.prepare("DELETE FROM likes WHERE target='post' AND target_id=?").run(postId);
  db.prepare('DELETE FROM post_edits WHERE post_id = ?').run(postId);
}

module.exports = {
  communityTimeline, currentMember, signIn, signOut, setName, thread, communityFeed, addComment, deleteComment, toggleLike, report,
  moderate, adminList, counts, setBanned, postStats, logEdit, editLog, deletePostData, author,
};
