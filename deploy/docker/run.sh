#!/usr/bin/env bash
# Build the Old World image from /opt/oldworld and (re)start its container on SWAG's network.
set -euo pipefail
APP_DIR=/opt/oldworld
CONF=/etc/oldworld-docker.conf   # written by install.sh: SWAG_CONTAINER, SWAG_NETWORK
# shellcheck source=/dev/null
. "$CONF"

ENV_FILE=/etc/oldworld.env
# Encryption key for follower email addresses: created once, kept outside the database and backups.
if ! grep -qE '^EMAIL_KEY=[0-9a-fA-F]{64}$' "$ENV_FILE"; then
  sed -i '/^EMAIL_KEY=/d' "$ENV_FILE"
  echo "EMAIL_KEY=$(openssl rand -hex 32)" >> "$ENV_FILE"
  echo "==> Created EMAIL_KEY in $ENV_FILE. Save a copy in your password manager:"
  echo "    without it, a restored backup cannot show follower email addresses."
fi
# Placeholders for the email settings, so they are easy to fill in.
for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS MAIL_FROM TURNSTILE_SITE_KEY TURNSTILE_SECRET_KEY ORIGIN_SECRET; do
  grep -q "^$k=" "$ENV_FILE" || echo "$k=" >> "$ENV_FILE"
done
chmod 600 "$ENV_FILE"
# The database and backups are readable only by their owner (the container keeps its access).
mkdir -p /var/lib/oldworld/data /var/lib/oldworld/backups
chmod 700 /var/lib/oldworld/data /var/lib/oldworld/backups

docker build -t oldworld:latest "$APP_DIR"
docker rm -f oldworld >/dev/null 2>&1 || true
docker run -d --name oldworld --restart unless-stopped \
  --env-file /etc/oldworld.env \
  -v /var/lib/oldworld/data:/data \
  -v /var/lib/oldworld/uploads:/uploads \
  --network "$SWAG_NETWORK" \
  oldworld:latest >/dev/null

echo -n "Waiting for Old World to start"
for _ in $(seq 1 30); do
  status="$(docker inspect -f '{{.State.Health.Status}}' oldworld 2>/dev/null || echo starting)"
  if [ "$status" = "healthy" ]; then echo " — running."; exit 0; fi
  echo -n "."; sleep 2
done
echo
echo "Old World did not report healthy. Recent log:"
docker logs --tail 40 oldworld
exit 1
