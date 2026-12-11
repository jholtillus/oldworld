# Configuration

Old World reads its settings from environment variables. For local use, put them in `.env` (copy `.env.example`). With Docker Compose they go in `.env` next to `docker-compose.yml`. With the SWAG installer they're in `/etc/oldworld.env`. Restart the site after any change.

**Format:** one `NAME=value` per line, with **no quotes** around values and no spaces around `=`.

Everything you can change in the back end (site name, colors, text, email wording) is stored in the database, not here.

## Required in production

| Variable | What it does |
|---|---|
| `PUBLIC_URL` | The site's public address, e.g. `https://example.com`. Used in email links, share previews and notifications. No trailing slash. |
| `ADMIN_PASSWORD` | The back-end password on **first start**. Afterwards, change it in **Settings → Account**. If it's empty on first start, a random password is printed in the log. |
| `EMAIL_KEY` | Encrypts follower email addresses. 64 hex characters: `openssl rand -hex 32`. **Back it up and never change it** once people have signed up (see below). In production, without it, sign-ups, the community and emails are switched off. Locally, a throwaway key is created in `.dev-email-key`. |
| `NODE_ENV` | `production` on a server: turns on secure cookies, HTTPS-only headers and caching. The Dockerfile sets it automatically. |

## General

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port the app listens on |
| `ADMIN_USERNAME` | `admin` | Back-end username |
| `SESSION_SECRET` | generated | Signs sign-in cookies. If empty, one is generated and saved in the database. Changing it signs everyone out. |
| `DATA_DIR` | `./data` | The database (`oldworld.db`) |
| `UPLOAD_DIR` | `./uploads` | Uploaded images |
| `SEED_DEMO` | `1` | `0` skips the demo posts on a new site |
| `TRUST_PROXY_HOPS` | `1` | How many proxies sit in front of the app. `1` for a reverse proxy (Caddy, nginx, SWAG); `2` for a CDN in front of the proxy; `0` when visitors connect to Node directly. Getting this right matters: it's how the app knows visitors' real addresses for rate limits and the security log. |

## Email

See [email.md](email.md) for setting up a sending service.

| Variable | Default | What it does |
|---|---|---|
| `SMTP_HOST` | | Sending service's SMTP server, e.g. `email-smtp.us-east-2.amazonaws.com` |
| `SMTP_PORT` | `587` | `587` (STARTTLS) or `465` (TLS) |
| `SMTP_USER`, `SMTP_PASS` | | SMTP credentials |
| `MAIL_FROM` | | Sender, e.g. `Old World <hello@example.com>`. The domain must be verified with your sending service. |
| `MAIL_RATE` | `2` | Emails per second. Amazon SES allows 1 in its sandbox and 14 or more in production. |
| `EMAIL_SKIP_DNS_CHECK` | `0` | `1` skips the check that a sign-up's email domain can receive mail. For offline development only. |

Until `SMTP_HOST` is set, emails are queued, not lost. They're sent once a service is connected.

## Optional

| Variable | What it does |
|---|---|
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Adds Cloudflare's free Turnstile bot check to the sign-up form. Your domain does not need to be on Cloudflare. Leave empty to go without; the form has other defenses ([security.md](security.md#bot-and-spam-defenses)). |
| `ORIGIN_SECRET` | Origin lock. When set, the app answers only requests carrying this value in an `X-Origin-Verify` header, so a CDN can't be bypassed ([security.md](security.md#origin-lock-behind-a-cdn)). |
| `BACKUP_BUCKET` | SWAG installer only: an S3 bucket name. The nightly backup copies the database and images there too ([backups-and-updates.md](backups-and-updates.md)). |

## The email key

Follower addresses are encrypted in the database with `EMAIL_KEY`, and the key is deliberately **not** stored in the database or in backups. A stolen database or backup reveals no addresses.

The consequence: **if the key is lost, the stored addresses can't be recovered**, and if it's changed, existing followers can no longer be read or emailed. Keep a copy in a password manager.

The same key also encrypts the private key used for app notifications and signs some links in emails.

## Files the app creates

| File | Purpose |
|---|---|
| `DATA_DIR/oldworld.db` (plus `-wal` and `-shm`) | The SQLite database: posts, pages, settings, followers, comments, statistics |
| `DATA_DIR/backups/` | Created by `scripts/backup.js` |
| `UPLOAD_DIR/` | Images, each in several sizes (WebP) |
