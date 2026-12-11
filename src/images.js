// Image processing and storage housekeeping.
//
// Every uploaded image becomes:
//   <id>.webp        full size, longest edge at most 3000px (used for full-screen viewing)
//   <id>-1600.webp   medium, 1600px wide (feed, articles, See It gallery on most screens)
//   <id>-640.webp    small, 640px wide (phones, thumbnails, avatars)
//   <id>-email.jpg   1200px JPEG (emails and social-media previews, which don't all support WebP)
// Location and camera data (EXIF) are removed. Animated GIFs are kept as they are.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const config = require('./config');
const { db, getSetting } = require('./db');

sharp.concurrency(1); // small servers: one image at a time keeps memory use low
sharp.cache(false);

const DIR = config.uploadDir;
const ORIGINALS = path.join(DIR, 'originals');
const VARIANT = /(-1600|-640)\.webp$|-email\.jpg$/;
const isOptimized = (src) => /^\/uploads\/[\w-]+\.webp$/.test(String(src || '')) && !VARIANT.test(src);
const variant = (src, kind) => (isOptimized(src) ? (kind === 'email' ? src.replace(/\.webp$/, '-email.jpg') : src.replace(/\.webp$/, `-${kind}.webp`)) : src);
const baseOf = (name) => name.replace(VARIANT, '').replace(/\.[a-z0-9]+$/i, '');

async function makeVariants(input, base) {
  const src = () => sharp(input, { failOn: 'none', limitInputPixels: 300e6 }).rotate();
  const out = (n) => path.join(DIR, n);
  await src().resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, effort: 4 }).toFile(out(`${base}.webp.tmp`));
  await src().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82, effort: 4 }).toFile(out(`${base}-1600.webp`));
  await src().resize({ width: 640, withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toFile(out(`${base}-640.webp`));
  await src().resize({ width: 1200, withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 80, mozjpeg: true }).toFile(out(`${base}-email.jpg`));
  fs.renameSync(out(`${base}.webp.tmp`), out(`${base}.webp`));
}

function retireOriginal(file) {
  if (getSetting('keep_original_uploads', false)) {
    fs.mkdirSync(ORIGINALS, { recursive: true });
    fs.renameSync(file, path.join(ORIGINALS, path.basename(file)));
  } else fs.rmSync(file, { force: true });
}

// Called for each newly uploaded file; returns the URL to store.
async function processUpload(file) {
  const name = path.basename(file);
  if (/\.gif$/i.test(name)) return `/uploads/${name}`;
  const base = baseOf(name);
  try {
    await makeVariants(file, base);
  } catch (e) {
    console.error('Image processing failed, keeping the original:', e.message);
    return `/uploads/${name}`;
  }
  if (path.basename(file) !== `${base}.webp`) retireOriginal(file);
  return `/uploads/${base}.webp`;
}

/* ---------------- References: which files the site uses ---------------- */
function referencedBases() {
  const texts = [];
  for (const r of db.prepare('SELECT images, cover_image, body FROM posts').all()) texts.push(r.images, r.cover_image, r.body);
  for (const r of db.prepare('SELECT html FROM pages').all()) texts.push(r.html);
  for (const r of db.prepare('SELECT src FROM gallery').all()) texts.push(r.src);
  for (const r of db.prepare('SELECT value FROM settings').all()) texts.push(r.value);
  for (const r of db.prepare('SELECT html FROM announcements').all()) texts.push(r.html);
  for (const r of db.prepare("SELECT html FROM email_jobs WHERE status = 'queued'").all()) texts.push(r.html);
  const bases = new Set();
  for (const t of texts) for (const m of String(t || '').matchAll(/\/uploads\/([\w.-]+)/g)) bases.add(baseOf(m[1]));
  return bases;
}

function listFiles() {
  return fs.readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isFile() && !d.name.startsWith('.'))
    .map((d) => { const st = fs.statSync(path.join(DIR, d.name)); return { name: d.name, size: st.size, mtime: st.mtimeMs }; });
}

function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) n += d.isFile() ? fs.statSync(path.join(dir, d.name)).size : d.isDirectory() ? dirSize(path.join(dir, d.name)) : 0;
  return n;
}

// Files that nothing on the site points to any more. Files from the last 24 hours are left alone,
// in case they belong to a post that is still being written.
function unusedFiles() {
  const used = referencedBases();
  const dayAgo = Date.now() - 864e5;
  return listFiles().filter((f) => !used.has(baseOf(f.name)) && f.mtime < dayAgo);
}

function stats() {
  const files = listFiles();
  const unused = unusedFiles();
  let disk = null;
  try { const s = fs.statfsSync(DIR); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch { /* not supported */ }
  const dbFile = path.join(config.dataDir, 'oldworld.db');
  return {
    images: { bytes: files.reduce((a, f) => a + f.size, 0), files: files.length },
    originals: { bytes: dirSize(ORIGINALS) },
    unused: { bytes: unused.reduce((a, f) => a + f.size, 0), files: unused.length, list: unused.slice(0, 200).map((f) => ({ name: f.name, size: f.size })) },
    toOptimize: pendingOptimize().length,
    database: { bytes: (fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0) + (fs.existsSync(`${dbFile}-wal`) ? fs.statSync(`${dbFile}-wal`).size : 0) },
    disk,
    keepOriginals: !!getSetting('keep_original_uploads', false),
  };
}

function deleteUnused() {
  const list = unusedFiles();
  for (const f of list) fs.rmSync(path.join(DIR, f.name), { force: true });
  return { files: list.length, bytes: list.reduce((a, f) => a + f.size, 0) };
}

/* ---------------- Converting images uploaded before resizing existed ---------------- */
// Images the site uses that don't have their smaller versions yet. Unused files are skipped:
// the cleanup tool removes those instead.
function pendingOptimize() {
  const files = listFiles();
  const names = new Set(files.map((f) => f.name));
  const used = referencedBases();
  return files.filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f.name) && !VARIANT.test(f.name)
    && !names.has(`${baseOf(f.name)}-640.webp`) && used.has(baseOf(f.name)));
}

function replaceEverywhere(from, to) {
  const q = (t, c) => db.prepare(`UPDATE ${t} SET ${c} = REPLACE(${c}, ?, ?) WHERE ${c} LIKE ?`).run(from, to, `%${from}%`);
  q('posts', 'images'); q('posts', 'cover_image'); q('posts', 'body');
  q('pages', 'html'); q('gallery', 'src'); q('settings', 'value'); q('announcements', 'html');
}

// Converts up to `limit` images per call (the admin page repeats until done).
async function optimizeExisting(limit = 15) {
  const todo = pendingOptimize().slice(0, limit);
  let saved = 0, done = 0;
  for (const f of todo) {
    const file = path.join(DIR, f.name);
    const base = baseOf(f.name);
    try {
      await makeVariants(file, base);
      const newName = `${base}.webp`;
      if (f.name !== newName) {
        replaceEverywhere(`/uploads/${f.name}`, `/uploads/${newName}`);
        retireOriginal(file);
      }
      saved += f.size - fs.statSync(path.join(DIR, newName)).size;
      done++;
    } catch (e) { console.error(`Could not convert ${f.name}:`, e.message); }
  }
  return { done, saved, remaining: pendingOptimize().length };
}

module.exports = { processUpload, variant, isOptimized, stats, deleteUnused, optimizeExisting };
