const path = require('node:path');
const fs = require('node:fs');

// Minimal .env loader (no dependency)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const root = path.join(__dirname, '..');
const config = {
  root,
  port: Number(process.env.PORT) || 3000,
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  production: process.env.NODE_ENV === 'production',
  adminUser: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  dataDir: path.resolve(root, process.env.DATA_DIR || 'data'),
  uploadDir: path.resolve(root, process.env.UPLOAD_DIR || 'uploads'),
  seedDemo: process.env.SEED_DEMO !== '0',
};
fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });
module.exports = config;
