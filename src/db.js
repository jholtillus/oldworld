process.removeAllListeners('warning'); // silence node:sqlite experimental warning
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const config = require('./config');

const db = new DatabaseSync(path.join(config.dataDir, 'oldworld.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('video','dispatch','article')),
  title TEXT NOT NULL DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',
  video_id TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  cover_image TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','draft')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_feed ON posts (status, published_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS pages (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  html TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  src TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email_enc TEXT NOT NULL,              -- AES-256-GCM encrypted address (key is outside the database)
  email_hash TEXT NOT NULL UNIQUE,      -- keyed fingerprint, for duplicate checks
  daily INTEGER NOT NULL DEFAULT 0,     -- "any day a new post is made"
  weekly INTEGER NOT NULL DEFAULT 0,    -- "weekly update"
  book INTEGER NOT NULL DEFAULT 0,      -- "only when the project is ready"
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','unsubscribed')),
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  unsubscribed_at TEXT,
  last_mail_at TEXT
);

CREATE TABLE IF NOT EXISTS email_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                   -- confirm | manage | daily | weekly | announcement | test
  subscriber_id INTEGER,
  to_override TEXT NOT NULL DEFAULT '', -- test emails to the admin
  ref_id INTEGER,                       -- announcement id or digest batch
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS email_jobs_queue ON email_jobs (status, id);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  audience TEXT NOT NULL,
  recipients INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER,                      -- NULL for a community post (question or comment not on a post)
  parent_id INTEGER,                    -- reply to another comment
  member_id INTEGER,                    -- subscriber id; NULL when written by the site author (admin)
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','pending')),
  pinned INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  edited_at TEXT
);
CREATE INDEX IF NOT EXISTS comments_post ON comments (post_id, status);
CREATE INDEX IF NOT EXISTS comments_parent ON comments (parent_id);

CREATE TABLE IF NOT EXISTS likes (
  member_id INTEGER NOT NULL,           -- 0 = the site author
  target TEXT NOT NULL CHECK (target IN ('post','comment')),
  target_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, target, target_id)
);
CREATE INDEX IF NOT EXISTS likes_target ON likes (target, target_id);

CREATE TABLE IF NOT EXISTS post_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  changes TEXT NOT NULL,                -- e.g. "text, images"
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

`);

// Columns added after the first release
const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
if (!cols('posts').includes('emailed_daily')) {
  db.exec("ALTER TABLE posts ADD COLUMN emailed_daily INTEGER NOT NULL DEFAULT 0");
  db.exec("ALTER TABLE posts ADD COLUMN emailed_weekly INTEGER NOT NULL DEFAULT 0");
  // Everything already published counts as sent, so the first digest only covers new posts.
  db.exec("UPDATE posts SET emailed_daily = 1, emailed_weekly = 1");
}

if (!cols('subscribers').includes('app_prompt')) {
  // '' = not asked yet, 'never' = said no (never ask again); app_prompt_at = when they closed it with ×
  db.exec("ALTER TABLE subscribers ADD COLUMN app_prompt TEXT NOT NULL DEFAULT ''");
  db.exec("ALTER TABLE subscribers ADD COLUMN app_prompt_at TEXT");
}

if (!cols('subscribers').includes('display_name')) {
  db.exec("ALTER TABLE subscribers ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
  db.exec('ALTER TABLE subscribers ADD COLUMN banned INTEGER NOT NULL DEFAULT 0');
  db.exec('ALTER TABLE subscribers ADD COLUMN session_v INTEGER NOT NULL DEFAULT 1');
}

const now = () => new Date().toISOString();

function getSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

module.exports = { db, now, getSetting, setSetting };
