# Backups and updates

Everything that matters is in two places:

| What | Where (Compose) | Where (SWAG installer) | Where (local / systemd) |
|---|---|---|---|
| **Database:** posts, pages, settings, followers, comments, statistics | volume `oldworld_app_data` → `/data/oldworld.db` | `/var/lib/oldworld/data` | `DATA_DIR` |
| **Images** | volume `oldworld_app_uploads` → `/uploads` | `/var/lib/oldworld/uploads` | `UPLOAD_DIR` |
| **Settings and keys** | `.env` | `/etc/oldworld.env` | `.env` or `/etc/oldworld.env` |

The settings file is deliberately not part of the backups: it holds `EMAIL_KEY`. **Keep a copy of it in your password manager.** A backup can't be fully restored without the same `EMAIL_KEY`.

## Backing up

### SWAG installer

Done for you: every night at 03:17 UTC, `oldworld-backup` saves the database (kept 30 days) and a snapshot of the images (kept 14 days; unchanged files take no extra space) to `/var/lib/oldworld/backups`. Run `sudo oldworld-backup` any time. `oldworld-update` also backs up before updating.

To copy backups to Amazon S3 as well: install the AWS CLI on the server, give it credentials that can write to a bucket (`aws configure`, or an instance role), and add `BACKUP_BUCKET=your-bucket` to `/etc/oldworld.env`.

### Docker Compose

`scripts/backup.js` makes a consistent, compressed copy of the database in `/data/backups` and keeps 30:

```bash
cd /opt/oldworld && sudo docker compose exec -T app node scripts/backup.js
```

To run it nightly and also copy images and backups to a folder on the host, add a cron job (`sudo crontab -e`):

```cron
17 3 * * * cd /opt/oldworld && docker compose exec -T app node scripts/backup.js >/dev/null && docker compose cp app:/data/backups /var/backups/oldworld-db && docker compose cp app:/uploads /var/backups/oldworld-uploads
```

### Local or systemd

```bash
node scripts/backup.js
```

writes to `DATA_DIR/backups`. Copy `UPLOAD_DIR` as well.

### Off the server

A backup on the same server doesn't help if the server is lost. Copy the backups somewhere else regularly: S3 or another object store (`aws s3 sync`, `rclone`), another machine (`rsync`), or your provider's automatic snapshots (Lightsail, DigitalOcean and others offer daily snapshots of the whole server for a small fee).

**Never copy the database file while the site is running** with a plain `cp`: it may be mid-write. Use `scripts/backup.js` or the SWAG `oldworld-backup`, which use SQLite's online backup.

## Restoring

1. Stop the site.
2. Put the backup in place, unzipped, as `oldworld.db`, and delete any `oldworld.db-wal` and `oldworld.db-shm` beside it.
3. Restore the images folder if needed.
4. Make sure the files belong to the app's user (in Docker, user 1000).
5. Start the site, with the **same `EMAIL_KEY`** as before.

For the SWAG installer, exact commands are in [deploy/docker/README.md](../deploy/docker/README.md#restoring-a-backup).

For Docker Compose:

```bash
cd /opt/oldworld && sudo docker compose stop app
```

```bash
gunzip -c oldworld-<DATE>.db.gz > oldworld.db && sudo docker compose cp oldworld.db app:/data/oldworld.db
```

```bash
sudo docker compose run --rm --user root app sh -c "rm -f /data/oldworld.db-wal /data/oldworld.db-shm && chown -R node:node /data"
```

```bash
sudo docker compose start app
```

## Moving to a new server

1. Back up on the old server, and copy the database backup, the images folder and the settings file to the new one.
2. Install Old World on the new server with the same settings file.
3. Restore the database and images as above, then start it.
4. Point the domain's DNS at the new server.

## Updating

Updates come from your copy of the repository. To pull improvements from the original template into your fork, use GitHub's **Sync fork** button, or:

```bash
git remote add upstream https://github.com/ORIGINAL-OWNER/oldworld.git
```

```bash
git fetch upstream && git merge upstream/main
```

Then deploy:

| Setup | Command |
|---|---|
| Docker Compose | `cd /opt/oldworld && sudo git pull && sudo docker compose up -d --build` |
| SWAG installer | `sudo oldworld-update` (backs up first) |
| systemd | see [deploying.md](deploying.md#everyday-commands-option-c) |
| Local | `git pull && npm install`, then restart |

**Database changes apply themselves.** New tables and columns are created on start, and one-off data changes run once from `MIGRATIONS` in `src/seed.js`. Back up before updating anyway.

Installed apps and the service worker pick up new versions on their next visit. If you change files that the service worker caches (icons, the offline page), bump `CACHE` in `public/sw.js`.

### Updating dependencies

```bash
npm outdated
```

```bash
npm update && npm audit
```

Test locally, then commit `package-lock.json`. The editor is rebuilt automatically by `npm install`.

### Node.js

Docker images use `node:22-slim` and get Node updates when rebuilt: `sudo docker compose build --pull && sudo docker compose up -d`. For systemd, update Node with your package manager.
