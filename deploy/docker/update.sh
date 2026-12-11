#!/usr/bin/env bash
# Pull the latest code from GitHub, rebuild and restart Old World. Usage: sudo oldworld-update
set -euo pipefail
APP_DIR=/opt/oldworld
BRANCH="$(git -C "$APP_DIR" rev-parse --abbrev-ref HEAD)"
/usr/local/bin/oldworld-backup || echo "Backup failed; continuing with update."
git -C "$APP_DIR" fetch origin "$BRANCH"
git -C "$APP_DIR" reset --hard "origin/$BRANCH"
install -m 755 "$APP_DIR/deploy/docker/run.sh" /usr/local/bin/oldworld-run
install -m 755 "$APP_DIR/deploy/docker/update.sh" /usr/local/bin/oldworld-update
install -m 755 "$APP_DIR/deploy/docker/backup.sh" /usr/local/bin/oldworld-backup
/usr/local/bin/oldworld-run
docker image prune -f >/dev/null
echo "Updated to $(git -C "$APP_DIR" log -1 --format='%h %s')"
