# Deploying

Old World is one Node.js process with a SQLite database file and a folder of images. It runs well on the smallest cloud servers (1 GB of memory is plenty; with 512 MB, add swap, see below).

Pick one:

| Option | Best for |
|---|---|
| [A. Docker Compose with Caddy](#option-a-docker-compose-with-caddy-recommended-for-a-new-server) | **A new server.** HTTPS is automatic. Recommended. |
| [B. Next to SWAG](#option-b-a-server-that-already-runs-swag) | A server that already hosts other sites with the SWAG container |
| [C. Plain Node.js with systemd and nginx](#option-c-plain-nodejs-with-systemd-and-nginx) | No Docker, or an existing nginx setup |

Then read [Behind a CDN](#behind-a-cdn) if you'll put CloudFront or similar in front, and [After deploying](#after-deploying).

---

## Before you start

1. **A server.** Any Linux VPS: AWS Lightsail, DigitalOcean, Hetzner, Linode, Vultr and so on. Ubuntu 24.04 LTS or Debian 12 are good choices. Open ports **80** and **443** in its firewall (on Lightsail: the instance's **Networking** tab).
2. **A domain.** At your DNS provider, create an **A record** for `example.com` pointing to the server's IP address, and optionally another for `www`. If the server has an IPv6 address, add an **AAAA** record too. Use a static IP (on Lightsail, attach a **static IP** first, or the address changes when the server restarts).
3. **Your copy of the code** on GitHub. Fork this repository (or use it as a template) so you can keep your changes and pull updates.
4. **An email key.** Run `openssl rand -hex 32` and save the result in your password manager. It becomes `EMAIL_KEY`.

### Small servers: add swap

Building the image or running `npm install` can run out of memory on servers with 1 GB or less, which shows up as a build that stops with "Killed" or exit code 137. Add 2 GB of swap once:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
```

```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## Option A: Docker Compose with Caddy (recommended for a new server)

[Caddy](https://caddyserver.com/) is a web server that gets and renews HTTPS certificates by itself. `docker-compose.yml` runs Old World and Caddy together.

### 1. Install Docker

On Ubuntu or Debian:

```bash
curl -fsSL https://get.docker.com | sudo sh
```

### 2. Get the code

```bash
sudo git clone https://github.com/YOUR-GITHUB-NAME/oldworld.git /opt/oldworld
```

```bash
cd /opt/oldworld
```

For a private repository, see [Private repositories](#private-repositories).

### 3. Settings

```bash
sudo cp .env.example .env
```

```bash
sudo nano .env
```

Set at least:

```ini
PUBLIC_URL=https://example.com
ADMIN_PASSWORD=a-long-password
EMAIL_KEY=the-64-character-key-you-generated
MAIL_FROM=Old World <hello@example.com>
```

Leave `DATA_DIR`, `UPLOAD_DIR` and `TRUST_PROXY_HOPS` alone; Compose sets them. Save with Ctrl+O, Enter, Ctrl+X. Then protect the file:

```bash
sudo chmod 600 .env
```

### 4. Your domain

```bash
sudo nano Caddyfile
```

Replace `example.com` on the first line with your domain. To serve `www` as well, write `example.com, www.example.com {`.

### 5. Start

```bash
sudo docker compose up -d --build
```

The first build takes a few minutes. Caddy requests the certificate as soon as it starts, which needs the DNS record from "Before you start" to be in place. Then open `https://example.com`.

```bash
sudo docker compose logs -f
```

shows what's happening (Ctrl+C to stop watching).

### Everyday commands (Option A)

Run these in `/opt/oldworld`:

| Task | Command |
|---|---|
| Update to the latest code | `sudo git pull && sudo docker compose up -d --build` |
| Restart after editing `.env` | `sudo docker compose up -d` |
| Log | `sudo docker compose logs --tail 100 app` |
| Back up the database | `sudo docker compose exec -T app node scripts/backup.js` |
| Reset two-step sign-in | `sudo docker compose exec app node scripts/disable-2fa.js` |
| Stop | `sudo docker compose down` (your content stays in Docker volumes) |

Content lives in the Docker volumes `oldworld_app_data` (database) and `oldworld_app_uploads` (images). The volume names start with the folder name, so they differ if you cloned into another folder. See [backups-and-updates.md](backups-and-updates.md) for backups.

---

## Option B: a server that already runs SWAG

If the server already hosts sites through [SWAG](https://docs.linuxserver.io/general/swag/) (the `linuxserver/swag` container), Old World can run as its own container next to it. The installer adds an nginx site config to SWAG, checks it before applying it, and sets up the commands `oldworld-run`, `oldworld-update` and `oldworld-backup` plus a nightly backup.

The full walkthrough is in **[deploy/docker/README.md](../deploy/docker/README.md)**. In short:

```bash
sudo git clone https://github.com/YOUR-GITHUB-NAME/oldworld.git /opt/oldworld
```

```bash
sudo DOMAIN=example.com WWW=1 bash /opt/oldworld/deploy/docker/install.sh
```

---

## Option C: plain Node.js with systemd and nginx

### 1. Install Node.js 22 and nginx

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt-get install -y nodejs nginx
```

### 2. A user and the code

```bash
sudo useradd --system --create-home --home-dir /opt/oldworld --shell /usr/sbin/nologin oldworld
```

```bash
sudo -u oldworld git clone https://github.com/YOUR-GITHUB-NAME/oldworld.git /opt/oldworld/app
```

```bash
cd /opt/oldworld/app && sudo -u oldworld npm ci --omit=dev
```

### 3. Settings

```bash
sudo mkdir -p /var/lib/oldworld/data /var/lib/oldworld/uploads && sudo chown -R oldworld: /var/lib/oldworld
```

Create `/etc/oldworld.env` (`sudo nano /etc/oldworld.env`):

```ini
NODE_ENV=production
PORT=3000
PUBLIC_URL=https://example.com
DATA_DIR=/var/lib/oldworld/data
UPLOAD_DIR=/var/lib/oldworld/uploads
TRUST_PROXY_HOPS=1
ADMIN_PASSWORD=a-long-password
EMAIL_KEY=the-64-character-key-you-generated
MAIL_FROM=Old World <hello@example.com>
```

```bash
sudo chmod 600 /etc/oldworld.env
```

### 4. A systemd service

Create `/etc/systemd/system/oldworld.service`:

```ini
[Unit]
Description=Old World
After=network.target

[Service]
User=oldworld
WorkingDirectory=/opt/oldworld/app
EnvironmentFile=/etc/oldworld.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/oldworld
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now oldworld
```

```bash
sudo systemctl status oldworld
```

### 5. nginx and HTTPS

Create `/etc/nginx/sites-available/oldworld`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name example.com www.example.com;

    client_max_body_size 320M;   # up to 12 large images at once

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/oldworld /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

Then get a certificate with Certbot, which also switches the config to HTTPS:

```bash
sudo apt-get install -y certbot python3-certbot-nginx && sudo certbot --nginx -d example.com -d www.example.com
```

### Everyday commands (Option C)

| Task | Command |
|---|---|
| Update | `cd /opt/oldworld/app && sudo -u oldworld git pull && sudo -u oldworld npm ci --omit=dev && sudo systemctl restart oldworld` |
| Restart | `sudo systemctl restart oldworld` |
| Log | `sudo journalctl -u oldworld -n 100` |
| Back up | `cd /opt/oldworld/app && sudo -u oldworld env $(sudo cat /etc/oldworld.env \| xargs) node scripts/backup.js` |
| Reset two-step sign-in | `cd /opt/oldworld/app && sudo -u oldworld env $(sudo cat /etc/oldworld.env \| xargs) node scripts/disable-2fa.js` |

---

## Behind a CDN

A CDN (Amazon CloudFront, a Lightsail distribution, Cloudflare, Bunny and so on) caches images and pages close to visitors. Old World works behind one with two settings:

1. **`TRUST_PROXY_HOPS=2`** (CDN → your web server → the app). This makes rate limits and the security log see visitors' real addresses rather than the CDN's.
2. **Forward cookies and query strings** for `/api/*`, `/admin*`, `/email/*` and `/notme/*`, or simply don't cache those paths. The app sends `Cache-Control` headers saying what may be cached: images and `/vendor/` files for a long time, pages briefly, the API and back end not at all. A CDN set to "use origin cache headers" does the right thing.

**Country statistics.** Analytics reads the visitor's country from CloudFront's `CloudFront-Viewer-Country` header or Cloudflare's `CF-IPCountry`. With CloudFront, add `CloudFront-Viewer-Country` to the headers forwarded to the origin (in an origin request policy). Without either header, countries show as unknown; everything else works.

### Origin lock behind a CDN

If the server's own address is public, people can bypass the CDN by visiting it directly. To stop that, have the CDN send a secret header and set `ORIGIN_SECRET` to the same value:

1. Generate a value: `openssl rand -hex 24`.
2. In CloudFront: **Origins → Edit → Add custom header**, name `X-Origin-Verify`, value: the secret. (Cloudflare: a Transform Rule that sets a request header.)
3. Add `ORIGIN_SECRET=the-secret` to your settings and restart.

Requests without the header then get a blank 403. Set the CDN header **before** setting `ORIGIN_SECRET`, or the site goes offline until both match.

> **Lightsail distributions** can't add custom headers. To use the origin lock on Lightsail, put a regular **CloudFront** distribution in front of the server instead.

---

## Private repositories

To clone a private repository on the server, give it a read-only **deploy key**:

```bash
sudo mkdir -p -m 700 /root/.ssh && sudo ssh-keygen -t ed25519 -N "" -f /root/.ssh/id_ed25519 && sudo cat /root/.ssh/id_ed25519.pub
```

On GitHub: the repository's **Settings → Deploy keys → Add deploy key**. Paste the line, leave write access off, save. Then:

```bash
sudo ssh -o StrictHostKeyChecking=accept-new -T git@github.com
```

and clone with the SSH address: `git@github.com:YOUR-GITHUB-NAME/oldworld.git`.

---

## After deploying

1. Open `https://example.com/admin` and sign in. Change the password in **Settings → Account** if you used a temporary one.
2. **Turn on two-step sign-in** (Settings → Two-step sign-in). See [security.md](security.md).
3. Delete the demo posts (Feed posts → **Delete all demo posts**) and work through the [customizing checklist](customizing.md#checklist-making-it-yours).
4. **Connect email** ([email.md](email.md)) and send yourself a test.
5. **Set up backups**, including a copy off the server ([backups-and-updates.md](backups-and-updates.md)). Turn on your provider's automatic snapshots too.
6. Optionally add the site to [Google Search Console](https://search.google.com/search-console).
