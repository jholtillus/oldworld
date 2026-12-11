# Security

Old World is built to be safe by default, but a few steps are yours. Start with the [checklist](#checklist).

## Checklist

- [ ] A long, unique back-end password (a password manager helps)
- [ ] **Two-step sign-in turned on**, recovery codes saved
- [ ] `EMAIL_KEY` saved in a password manager
- [ ] Settings file readable only by root: `chmod 600 .env` or `/etc/oldworld.env`
- [ ] HTTPS working, `NODE_ENV=production` (automatic in Docker)
- [ ] `TRUST_PROXY_HOPS` matches your setup ([configuration.md](configuration.md))
- [ ] A security alert address set in **Security log**, and email connected
- [ ] Backups copied off the server ([backups-and-updates.md](backups-and-updates.md))
- [ ] The server's own updates on: `sudo apt-get install -y unattended-upgrades` on Ubuntu or Debian
- [ ] SSH with keys only, or your provider's browser terminal; only ports 22, 80 and 443 open

## Two-step sign-in

**Settings → Two-step sign-in → Set up.** Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy, Bitwarden and so on), enter the 6-digit code, and **save the recovery codes** it shows. Each recovery code works once, in place of an app code.

The app's secret is stored encrypted with `EMAIL_KEY`; recovery codes are stored only as one-way hashes.

### Lost your phone?

1. Sign in with your password and a **recovery code**. Then turn two-step sign-in off and on again with your new phone.
2. If you've also lost the recovery codes, turn it off from the server:

| Setup | Command |
|---|---|
| Docker Compose | `sudo docker compose exec app node scripts/disable-2fa.js` |
| SWAG installer | `sudo docker exec oldworld node scripts/disable-2fa.js` |
| systemd | see [deploying.md](deploying.md#everyday-commands-option-c) |

Then sign in with your password and set it up again.

### Forgot the password?

Set a new one from the server, using the command style above:

```bash
sudo docker compose exec app node -e "require('./src/auth').changePassword('new-long-password')"
```

(With the SWAG installer: `sudo docker exec oldworld node -e "..."`.) Restart is not needed.

## Security log

**Security log** lists sign-ins, failed attempts, lockouts, two-step sign-in changes, password changes and other important changes, with the time, device, approximate location and address. Entries are kept 180 days.

It emails you when someone signs in from a device it hasn't seen before, and when sign-in is locked after repeated failures. Alerts go to the address set there (or the test-email address), once email is connected.

## What's built in

**Sign-in**
- Passwords hashed with scrypt; sessions in signed, `HttpOnly`, `SameSite=Lax` cookies (`Secure` in production), valid 14 days
- Throttling: 10 failures per address per 15 minutes, and 30 failures from all addresses together
- Optional TOTP two-step sign-in with recovery codes

**Requests**
- Content Security Policy with a per-request nonce: no inline scripts run unless the server put them there
- `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, `X-Content-Type-Options`
- Cross-site form posts are refused (Origin check on every change)
- API rate limit: 240 requests per minute per address
- All user content is sanitized (`sanitize-html`) on the server; the editor's output is filtered to an allow-list of tags and styles
- Uploads: images only, re-encoded by `sharp` (which strips hidden data, location included), 25 MB each; originals aren't served

**Followers and community**
- Double opt-in sign-up; email addresses encrypted at rest; links in emails are signed
- Bot and spam defenses (below); a word filter; optional approval of new comments; reporting; per-member blocking

### Bot and spam defenses

The sign-up form has:
- a hidden "honeypot" field that only bots fill in
- a signed time-trap: forms sent within 3 seconds are refused
- a check that the email domain can receive mail
- limits: 5 sign-ups per address per hour, 300 per hour site-wide
- optionally, Cloudflare **Turnstile** (`TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`); free, and your domain doesn't need to be on Cloudflare

Comments are limited per member, and only confirmed followers can comment.

## Origin lock behind a CDN

Set `ORIGIN_SECRET` so the app answers only requests carrying it in an `X-Origin-Verify` header, which your CDN adds. Then nobody can skip the CDN by using the server's address. Setup: [deploying.md](deploying.md#origin-lock-behind-a-cdn).

## Secrets

| Secret | Where | If it leaks |
|---|---|---|
| `EMAIL_KEY` | settings file only | With a copy of the database, addresses could be read. There's no rotation tool: guard it. |
| `SESSION_SECRET` | settings file, or generated in the database | Change it (or delete the `_session_secret` setting) and restart: everyone is signed out |
| `SMTP_PASS` | settings file | Make new credentials with your provider and delete the old ones |
| `ORIGIN_SECRET` | settings file and CDN | Change both |

Never commit `.env` (it's in `.gitignore`).

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md).
