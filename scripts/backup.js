// Database backup that works anywhere: a consistent copy of the SQLite database, compressed, kept 30 days.
// Images live in UPLOAD_DIR: copy that folder too (it only changes when you upload or delete).
//
//   node scripts/backup.js                                   (from the project folder)
//   docker compose exec -T app node scripts/backup.js        (Docker Compose)
//
// Backups are written to DATA_DIR/backups. Copy them somewhere off the server as well.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { DatabaseSync, backup } = require('node:sqlite');
const config = require('../src/config');

(async () => {
  const dir = path.join(config.dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tmp = path.join(dir, `.tmp-${stamp}.db`);
  const db = new DatabaseSync(path.join(config.dataDir, 'oldworld.db'), { readOnly: true });
  await backup(db, tmp);
  db.close();
  const out = path.join(dir, `oldworld-${stamp}.db.gz`);
  fs.writeFileSync(out, zlib.gzipSync(fs.readFileSync(tmp)), { mode: 0o600 });
  fs.rmSync(tmp);
  const old = fs.readdirSync(dir).filter((f) => /^oldworld-.*\.db\.gz$/.test(f)).sort().slice(0, -30);
  old.forEach((f) => fs.rmSync(path.join(dir, f)));
  console.log(`Saved ${out}${old.length ? ` (removed ${old.length} older)` : ''}`);
})().catch((e) => { console.error('Backup failed:', e.message); process.exit(1); });
