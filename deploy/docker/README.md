# Installing Old World on a server that already runs SWAG

Use this guide when a Linux server already hosts other sites through **SWAG** (the `linuxserver/swag` Docker container). Old World runs in its own Docker container next to SWAG. SWAG keeps handling all web traffic and HTTPS, and passes requests for your Old World domain to Old World.

Nothing else on the server changes. The installer checks the new SWAG setting before applying it, and if SWAG rejects it, the installer removes it so your other sites are not affected.

What lives where:
- **Code:** `/opt/oldworld`
- **Content:** `/var/lib/oldworld/data` (database) and `/var/lib/oldworld/uploads` (images)
- **Backups:** `/var/lib/oldworld/backups`
- **Settings and secrets:** `/etc/oldworld.env`

---

## 1. Point the domain at the server

Where your domain's DNS is managed, create an **A record** for `yourdomain.com` pointing to the server's static IP. Optionally add one for `www.yourdomain.com` as well. This is the same IP your other sites use.

## 2. Give the server read access to the GitHub repository

Skip this step if your repository is public, and clone with `https://github.com/YOUR-GITHUB-NAME/oldworld.git` in step 3 instead.

In a terminal on the server, run:

```bash
sudo mkdir -p -m 700 /root/.ssh && sudo ssh-keygen -t ed25519 -N "" -f /root/.ssh/id_ed25519 && sudo cat /root/.ssh/id_ed25519.pub
```

If it says the key already exists, answer `n` and run just:

```bash
sudo cat /root/.ssh/id_ed25519.pub
```

Copy the line it prints. On GitHub, open the repository's **Settings → Deploy keys → Add deploy key**, paste it, name it after the server, leave write access off, and save. Then accept GitHub's host key:

```bash
sudo ssh -o StrictHostKeyChecking=accept-new -T git@github.com
```

The message "You've successfully authenticated" means it worked.

## 3. Install

```bash
sudo git clone git@github.com:YOUR-GITHUB-NAME/oldworld.git /opt/oldworld
```

```bash
sudo DOMAIN=yourdomain.com WWW=1 bash /opt/oldworld/deploy/docker/install.sh
```

Leave out `WWW=1` if you did not create the `www` record. If your SWAG container isn't named `swag`, add `SWAG_CONTAINER=its-name`. If a CDN sits in front of SWAG, set `TRUST_PROXY_HOPS=2` in `/etc/oldworld.env` afterwards (see [docs/deploying.md](../../docs/deploying.md#behind-a-cdn)). The first build takes a few minutes. When it finishes, the installer prints:
- the **admin login**. Write it down.
- whether SWAG's **HTTPS certificate** already covers the domain.

## 4. Add the domain to the HTTPS certificate (if the installer asks)

**If SWAG was started without a compose file**, or SWAG's main domain no longer points to this server, recreate SWAG with the right domains instead:

```bash
sudo bash /opt/oldworld/deploy/docker/swag-set-domain.sh yourdomain.com www.yourdomain.com
```

This script:
- keeps SWAG's image, folders, ports and other settings, and changes only its domains
- skips any domain that doesn't point to this server
- keeps the old container until the new certificate succeeds, and puts the old one back automatically if it fails

When it succeeds, re-run the install command it prints.

**If SWAG was started from a compose file:**

SWAG issues one certificate for all the sites it serves. If the installer reports **"ONE STEP LEFT"**, it also prints:
- the exact `EXTRA_DOMAINS=…` line to use
- the folder of the compose file SWAG was started from, and the command to run afterwards

Open the compose file in that folder:

```bash
sudo nano <that folder>/docker-compose.yml
```

Under the `swag` service's `environment:` section, add or update the `EXTRA_DOMAINS` line exactly as printed. Save with Ctrl+O, Enter, Ctrl+X, then run the command the installer printed:

```bash
cd <that folder> && sudo docker compose up -d swag
```

SWAG restarts and requests the updated certificate. Your sites are offline for roughly 10–30 seconds while it restarts.

To watch the certificate being issued:

```bash
sudo docker logs -f swag
```

Press Ctrl+C to stop watching.

Then open `https://yourdomain.com`, sign in at `/admin`, change the password under **Settings → Account**, and delete the demo posts.

## 5. Support page

The site doesn't take payments itself. To accept support through Ko-fi, Patreon or similar, add the link under **Admin → Settings → Support the Project — other support link**.

## 6. Follower emails

Connect a sending service such as Amazon SES by following [docs/email.md](../../docs/email.md). Put the SMTP settings in `/etc/oldworld.env` (no quotes around values):

```
SMTP_HOST=email-smtp.us-east-2.amazonaws.com
SMTP_PORT=587
SMTP_USER=<SMTP username>
SMTP_PASS=<SMTP password>
MAIL_FROM=Old World <hello@example.com>
```

Then restart:
```bash
sudo oldworld-run
```

Until email is connected, sign-ups still work, but their emails (confirmations included) wait in a queue. **Admin → Email & announcements** shows the connection status.

## 7. Optional: stronger bot check (Cloudflare Turnstile)

The sign-up form already has several defenses against bots. For extra protection, add Cloudflare's free Turnstile check. It is usually invisible to people, and you don't need to move your domain to Cloudflare.

1. Create a free Cloudflare account, open **Turnstile → Add widget**, enter your domain, and choose **Managed**.
2. Copy the **site key** and **secret key** into `/etc/oldworld.env` as `TURNSTILE_SITE_KEY=` and `TURNSTILE_SECRET_KEY=`.
3. Restart:
   ```bash
   sudo oldworld-run
   ```

## 8. Keep the email encryption key safe

Follower addresses are encrypted with `EMAIL_KEY`, which is stored in `/etc/oldworld.env` and not in the database or the backups. That way, a copied database or backup shows no addresses.

To see the key:
```bash
sudo grep EMAIL_KEY /etc/oldworld.env
```
Save a copy in your password manager. **If the key is lost, stored addresses cannot be recovered.** Never change it once people have signed up.

---

## Everyday commands

| Task | Command |
|---|---|
| Deploy the latest code from GitHub (takes a backup first) | `sudo oldworld-update` |
| Restart Old World (e.g. after editing `/etc/oldworld.env`) | `sudo oldworld-run` |
| Back up now (also runs nightly at 03:17 UTC: database kept 30 days, image snapshots 14 days) | `sudo oldworld-backup` |
| See Old World's log | `sudo docker logs --tail 100 oldworld` |
| List backups | `ls /var/lib/oldworld/backups` |

Your hosting provider's **automatic snapshots** (on Lightsail, the instance's Snapshots tab) are also worth turning on. They back up the whole server, including your other sites.

To also copy backups off the server to Amazon S3, install the AWS CLI, give the server credentials that can write to a bucket, and add `BACKUP_BUCKET=your-bucket-name` to `/etc/oldworld.env`.

## Restoring a backup

Backups live in `/var/lib/oldworld/backups`:
- `db/`: one compressed database copy per night, the last 30.
- `uploads/`: one image snapshot per night, the last 14.

List them:
```bash
ls /var/lib/oldworld/backups/db /var/lib/oldworld/backups/uploads
```

**Restore a single deleted image** from a snapshot. Replace `<SNAPSHOT>` and `<FILE>`:
```bash
sudo cp -a /var/lib/oldworld/backups/uploads/<SNAPSHOT>/<FILE> /var/lib/oldworld/uploads/
```

**Restore everything** to a given night. Replace `<DATE>` with the name of a backup:
```bash
sudo docker stop oldworld
gunzip -c /var/lib/oldworld/backups/db/oldworld-<DATE>.db.gz | sudo tee /var/lib/oldworld/data/oldworld.db > /dev/null
sudo rm -f /var/lib/oldworld/data/oldworld.db-wal /var/lib/oldworld/data/oldworld.db-shm
sudo cp -a /var/lib/oldworld/backups/uploads/<DATE>/. /var/lib/oldworld/uploads/
sudo chown -R 1000:1000 /var/lib/oldworld/data /var/lib/oldworld/uploads
sudo docker start oldworld
```

## Removing Old World

```bash
sudo docker rm -f oldworld
```

```bash
sudo rm "$(. /etc/oldworld-docker.conf; echo "$SWAG_CONFIG")/nginx/site-confs/oldworld.conf"
```

```bash
sudo docker exec swag nginx -s reload
```

The content in `/var/lib/oldworld` is left in place until you delete it.
