#!/usr/bin/env bash
# Install Old World on a server where SWAG (linuxserver/swag) already serves websites.
# Usage: sudo DOMAIN=example.com WWW=1 bash /opt/oldworld/deploy/docker/install.sh
# Optional: SWAG_CONTAINER=swag (default)
set -euo pipefail

: "${DOMAIN:?Set DOMAIN, e.g. DOMAIN=example.com}"
SWAG_CONTAINER="${SWAG_CONTAINER:-swag}"
APP_DIR=/opt/oldworld
STATE_DIR=/var/lib/oldworld
ENV_FILE=/etc/oldworld.env
CONF=/etc/oldworld-docker.conf

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo."; exit 1; fi
if [ ! -f "$APP_DIR/Dockerfile" ]; then echo "Clone the repository to $APP_DIR first."; exit 1; fi
if ! docker inspect "$SWAG_CONTAINER" >/dev/null 2>&1; then echo "No container named '$SWAG_CONTAINER'. Set SWAG_CONTAINER=<name>."; exit 1; fi

SERVER_NAMES="$DOMAIN"
[ "${WWW:-0}" = "1" ] && SERVER_NAMES="$DOMAIN www.$DOMAIN"

echo "==> Reading SWAG's setup"
SWAG_CONFIG="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/config"}}{{.Source}}{{end}}{{end}}' "$SWAG_CONTAINER")"
[ -d "$SWAG_CONFIG/nginx/site-confs" ] || { echo "Could not find SWAG's nginx/site-confs folder (config: '$SWAG_CONFIG')."; exit 1; }
SWAG_NETWORK="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$SWAG_CONTAINER" | awk '{print $1}')"
if [ "$SWAG_NETWORK" = "bridge" ] || [ "$SWAG_NETWORK" = "host" ] || [ -z "$SWAG_NETWORK" ]; then
  # The default bridge network has no name lookup between containers, so give them a shared network.
  SWAG_NETWORK=oldworld-net
  docker network inspect "$SWAG_NETWORK" >/dev/null 2>&1 || docker network create "$SWAG_NETWORK" >/dev/null
  docker network connect "$SWAG_NETWORK" "$SWAG_CONTAINER" 2>/dev/null || true
  echo "    Connected SWAG to a new shared network '$SWAG_NETWORK'."
fi
echo "    SWAG config folder: $SWAG_CONFIG"
echo "    Docker network:     $SWAG_NETWORK"
printf 'SWAG_CONTAINER=%s\nSWAG_NETWORK=%s\nSWAG_CONFIG=%s\n' "$SWAG_CONTAINER" "$SWAG_NETWORK" "$SWAG_CONFIG" > "$CONF"

echo "==> Preparing storage"
mkdir -p "$STATE_DIR/data" "$STATE_DIR/uploads" "$STATE_DIR/backups"
chown -R 1000:1000 "$STATE_DIR/data" "$STATE_DIR/uploads"   # the container runs as user 1000

NEW_PASSWORD=""
if [ ! -f "$ENV_FILE" ]; then
  echo "==> Writing $ENV_FILE"
  NEW_PASSWORD="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
  cat > "$ENV_FILE" <<ENV
NODE_ENV=production
PUBLIC_URL=https://${DOMAIN}
ADMIN_USERNAME=admin
ADMIN_PASSWORD=${NEW_PASSWORD}
SESSION_SECRET=$(openssl rand -hex 32)
SEED_DEMO=1
# Optional: S3 bucket for nightly backups
BACKUP_BUCKET=
# Follower emails: encryption key for stored addresses (back this up separately!)
EMAIL_KEY=$(openssl rand -hex 32)
# Sending service (Amazon SES SMTP settings). No quotes around values.
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
MAIL_FROM=Old World <hello@${DOMAIN}>
# Optional bot check for the sign-up form (Cloudflare Turnstile)
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
# Optional origin lock (only with a CloudFront distribution that adds the X-Origin-Verify header)
ORIGIN_SECRET=
ENV
  chmod 600 "$ENV_FILE"
fi

echo "==> Building and starting Old World (first build takes a few minutes)"
install -m 755 "$APP_DIR/deploy/docker/run.sh" /usr/local/bin/oldworld-run
install -m 755 "$APP_DIR/deploy/docker/update.sh" /usr/local/bin/oldworld-update
install -m 755 "$APP_DIR/deploy/docker/backup.sh" /usr/local/bin/oldworld-backup
/usr/local/bin/oldworld-run

echo "==> Adding the site to SWAG"
SITE_CONF="$SWAG_CONFIG/nginx/site-confs/oldworld.conf"
sed "s/DOMAIN_PLACEHOLDER/${SERVER_NAMES}/" "$APP_DIR/deploy/docker/oldworld.conf" > "$SITE_CONF"
if docker exec "$SWAG_CONTAINER" nginx -t >/tmp/oldworld-nginx-test.log 2>&1; then
  docker exec "$SWAG_CONTAINER" nginx -s reload
  echo "    SWAG reloaded. Your other sites were not interrupted."
else
  rm -f "$SITE_CONF"
  echo "    SWAG rejected the new site config, so it was removed and nothing changed:"
  cat /tmp/oldworld-nginx-test.log
  exit 1
fi

cat > /etc/cron.d/oldworld-backup <<CRON
17 3 * * * root /usr/local/bin/oldworld-backup >> /var/log/oldworld-backup.log 2>&1
CRON

echo "==> Checking SWAG's HTTPS certificate"
ENVS="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$SWAG_CONTAINER")"
getenv() { printf '%s\n' "$ENVS" | sed -n "s/^$1=//p" | head -1; }
URL="$(getenv URL)"; SUBS="$(getenv SUBDOMAINS)"; EXTRA="$(getenv EXTRA_DOMAINS)"
ONLY_SUBS="$(getenv ONLY_SUBDOMAINS)"; VALIDATION="$(getenv VALIDATION)"
covered() {
  local d="$1"
  case ",${EXTRA// /}," in *",$d,"*) return 0 ;; esac
  [ "$d" = "$URL" ] && [ "$ONLY_SUBS" != "true" ] && return 0
  if [ "${d%."$URL"}" != "$d" ]; then
    local label="${d%."$URL"}"
    [ "$SUBS" = "wildcard" ] && return 0
    case ",${SUBS// /}," in *",$label,"*) return 0 ;; esac
  fi
  return 1
}
MISSING=""
for d in $SERVER_NAMES; do covered "$d" || MISSING="$MISSING $d"; done
MISSING="${MISSING# }"

echo
echo "================================================================"
echo " Old World is running behind SWAG."
if [ -n "$NEW_PASSWORD" ]; then
  echo " Admin login: admin / ${NEW_PASSWORD}"
  echo " Write this down, then change it under Admin > Settings > Account."
fi
if [ -z "$MISSING" ]; then
  echo " The HTTPS certificate already covers ${SERVER_NAMES}."
  echo " Site:  https://${DOMAIN}    Admin: https://${DOMAIN}/admin"
else
  echo
  echo " ONE STEP LEFT: SWAG's certificate does not yet cover: ${MISSING}"
  echo " SWAG currently: URL=${URL}  SUBDOMAINS=${SUBS:-<none>}  EXTRA_DOMAINS=${EXTRA:-<none>}  VALIDATION=${VALIDATION:-<none>}"
  NEW_EXTRA="${EXTRA:+$EXTRA,}$(echo "$MISSING" | tr ' ' ',')"
  echo " Add this to SWAG's settings:   EXTRA_DOMAINS=${NEW_EXTRA}"
  COMPOSE_DIR="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$SWAG_CONTAINER" 2>/dev/null || true)"
  if [ -n "$COMPOSE_DIR" ] && [ "$COMPOSE_DIR" != "<no value>" ]; then
    echo " SWAG was started from the compose file in: ${COMPOSE_DIR}"
    echo " Edit it, set EXTRA_DOMAINS as above, then run:"
    echo "     cd ${COMPOSE_DIR} && sudo docker compose up -d ${SWAG_CONTAINER}"
  else
    echo " SWAG was not started with docker compose; send this output to your developer."
  fi
  [ "$VALIDATION" = "dns" ] && echo " Note: SWAG uses DNS validation; the new domain must be in the same DNS provider account, or switch to http validation."
fi
echo " Everyday commands: sudo oldworld-update | sudo oldworld-run | sudo oldworld-backup"
echo "================================================================"
