// "Request a feature": suggestions from visitors, reviewed in the back end.
const { db, now } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS feature_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  body TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  member_id INTEGER,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','planned','done','declined')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);`);

const STATUSES = { new: 'New', planned: 'Planned', done: 'Done', declined: 'Not planned' };
const hits = new Map();
function tooMany(ip) {
  const t = Date.now();
  const list = (hits.get(ip) || []).filter((x) => t - x < 3600e3);
  if (list.length >= 5) return true;
  list.push(t); hits.set(ip, list);
  if (hits.size > 10000) hits.clear();
  return false;
}

function add({ body, name, website, ageSeconds }, { ip, member }) {
  if (website) return { ok: true, ignored: true }; // hidden field only bots fill in
  if (ageSeconds !== null && ageSeconds < 3) return { ok: true, ignored: true }; // sent faster than a person can type
  const text = String(body || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if ([...text].length < 5) return { error: 'Please describe the feature in a few words.' };
  if ([...text].length > 2000) return { error: 'Please keep it under 2,000 characters.' };
  if (tooMany(ip)) return { error: 'Thank you! You’ve sent several requests already. Please try again later.' };
  const who = member ? (member.display_name || '') : String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const r = db.prepare('INSERT INTO feature_requests (body, name, member_id, created_at) VALUES (?,?,?,?)').run(text, who, member ? member.id : null, now());
  return { ok: true, id: Number(r.lastInsertRowid), body: text, name: who };
}

function list(status = 'all') {
  const where = STATUSES[status] ? 'WHERE status = ?' : '';
  const rows = db.prepare(`SELECT * FROM feature_requests ${where} ORDER BY id DESC LIMIT 500`).all(...(STATUSES[status] ? [status] : []));
  const counts = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, 0]));
  for (const r of db.prepare('SELECT status, COUNT(*) AS n FROM feature_requests GROUP BY status').all()) counts[r.status] = Number(r.n);
  return { requests: rows, counts, statuses: STATUSES };
}
function update(id, { status, note }) {
  const row = db.prepare('SELECT * FROM feature_requests WHERE id = ?').get(Number(id));
  if (!row) return { error: 'Not found.' };
  db.prepare('UPDATE feature_requests SET status = ?, note = ? WHERE id = ?').run(STATUSES[status] ? status : row.status, note === undefined ? row.note : String(note).slice(0, 1000), row.id);
  return { ok: true };
}
function remove(id) { db.prepare('DELETE FROM feature_requests WHERE id = ?').run(Number(id)); return { ok: true }; }
const newCount = () => Number(db.prepare("SELECT COUNT(*) AS n FROM feature_requests WHERE status = 'new'").get().n);

module.exports = { add, list, update, remove, newCount, STATUSES };
