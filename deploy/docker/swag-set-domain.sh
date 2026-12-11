#!/usr/bin/env bash
# Recreate the existing SWAG container with new domains, keeping everything else
# (image, folders, ports, networks, settings) the same. The old container is kept
# until the new one has a working certificate, and restored automatically if it fails.
#
# Usage: sudo bash /opt/oldworld/deploy/docker/swag-set-domain.sh example.com [www.example.com ...]
# The first domain becomes SWAG's main domain (URL); the rest go in EXTRA_DOMAINS.
# Domains that do not point to this server are skipped, because one bad domain
# makes the whole certificate request fail.
set -euo pipefail

SWAG="${SWAG_CONTAINER:-swag}"
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
[ $# -ge 1 ] || { echo "Usage: $0 main-domain [extra-domain ...]"; exit 1; }
docker inspect "$SWAG" >/dev/null 2>&1 || { echo "No container named '$SWAG'."; exit 1; }

SERVER_IP="$(curl -s --max-time 10 http://checkip.amazonaws.com | tr -d '[:space:]')"
echo "==> This server's address: $SERVER_IP"
DOMAINS=()
for d in "$@"; do
  ip="$(getent ahostsv4 "$d" 2>/dev/null | awk 'NR==1{print $1}' || true)"
  if [ "$ip" = "$SERVER_IP" ]; then
    DOMAINS+=("$d"); echo "    $d -> $ip  (included)"
  else
    echo "    $d -> ${ip:-no address}  (SKIPPED: does not point to this server)"
  fi
done
[ ${#DOMAINS[@]} -ge 1 ] || { echo "None of the domains point to this server yet. Check DNS and try again."; exit 1; }
URL="${DOMAINS[0]}"
EXTRA="$(IFS=,; echo "${DOMAINS[*]:1}")"

echo "==> Reading the current SWAG setup"
BACKUP="/root/swag-inspect-$(date -u +%Y%m%dT%H%M%SZ).json"
docker inspect "$SWAG" > "$BACKUP"
echo "    Saved a full copy of its settings to $BACKUP"

IMAGE="$(docker inspect -f '{{.Config.Image}}' "$SWAG")"
RESTART="$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$SWAG")"
case "$RESTART" in ""|no) RESTART=unless-stopped ;; esac

ARGS=(--name "$SWAG" --restart "$RESTART")
for cap in $(docker inspect -f '{{range .HostConfig.CapAdd}}{{.}} {{end}}' "$SWAG"); do ARGS+=(--cap-add "$cap"); done

# Settings: keep the user-set ones, replace the domains.
KEEP='^(PUID|PGID|TZ|EMAIL|VALIDATION|STAGING|DNSPLUGIN|CERTPROVIDER|PROPAGATION|DUCKDNSTOKEN|MAXMINDDB_LICENSE_KEY|DOCKER_MODS|DISABLE_F2B|SWAG_AUTORELOAD|UMASK)='
while IFS= read -r line; do
  [ -n "$line" ] && ARGS+=(-e "$line")
done < <(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$SWAG" | grep -E "$KEEP" | grep -vE '^[A-Z_]+=$' || true)
ARGS+=(-e "URL=$URL" -e "SUBDOMAINS=" -e "EXTRA_DOMAINS=$EXTRA" -e "ONLY_SUBDOMAINS=false")
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$SWAG" | grep -q '^VALIDATION=.' || ARGS+=(-e "VALIDATION=http")

# Folders
while IFS='|' read -r type src name dst rw; do
  [ -z "$type" ] && continue
  opt=""; [ "$rw" = "false" ] && opt=":ro"
  if [ "$type" = "bind" ]; then ARGS+=(-v "$src:$dst$opt"); elif [ "$type" = "volume" ]; then ARGS+=(-v "$name:$dst$opt"); fi
done < <(docker inspect -f '{{range .Mounts}}{{.Type}}|{{.Source}}|{{.Name}}|{{.Destination}}|{{.RW}}{{println}}{{end}}' "$SWAG")

# Ports
while IFS='|' read -r cport hip hport; do
  [ -z "$cport" ] && continue
  if [ -n "$hip" ] && [ "$hip" != "0.0.0.0" ]; then ARGS+=(-p "$hip:$hport:$cport"); else ARGS+=(-p "$hport:$cport"); fi
done < <(docker inspect -f '{{range $p, $b := .HostConfig.PortBindings}}{{range $b}}{{$p}}|{{.HostIp}}|{{.HostPort}}{{println}}{{end}}{{end}}' "$SWAG")

# Networks
mapfile -t NETS < <(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{println}}{{end}}' "$SWAG" | sed '/^$/d')
[ ${#NETS[@]} -ge 1 ] && ARGS+=(--network "${NETS[0]}")

echo "==> New domains: URL=$URL  EXTRA_DOMAINS=${EXTRA:-<none>}"
echo "==> Replacing the SWAG container (old one kept as '${SWAG}-old' until this succeeds)"
docker rm -f "${SWAG}-old" >/dev/null 2>&1 || true
docker stop "$SWAG" >/dev/null
docker rename "$SWAG" "${SWAG}-old"

rollback() {
  echo "==> Restoring the original SWAG container"
  docker rm -f "$SWAG" >/dev/null 2>&1 || true
  docker rename "${SWAG}-old" "$SWAG"
  docker start "$SWAG" >/dev/null
  echo "    Restored. Nothing has changed."
}

if ! docker run -d "${ARGS[@]}" "$IMAGE" >/dev/null; then
  echo "Could not start the new SWAG container."; rollback; exit 1
fi
for n in "${NETS[@]:1}"; do docker network connect "$n" "$SWAG" 2>/dev/null || true; done

echo -n "==> Requesting the certificate (up to 3 minutes)"
for _ in $(seq 1 90); do
  logs="$(docker logs "$SWAG" 2>&1 || true)"
  if grep -q "Server ready" <<<"$logs"; then
    echo " — done."
    docker rm -f "${SWAG}-old" >/dev/null
    echo
    echo "SWAG now serves: ${DOMAINS[*]}"
    echo "Next, connect Old World to it:"
    WWWFLAG=""; [[ " ${DOMAINS[*]} " == *" www.$URL "* ]] && WWWFLAG="WWW=1 "
    echo "    sudo DOMAIN=$URL ${WWWFLAG}bash /opt/oldworld/deploy/docker/install.sh"
    exit 0
  fi
  if grep -q "Cert does not exist\|Some challenges have failed" <<<"$logs"; then
    echo " — failed:"
    grep -E "Domain:|Detail:|Hint:|ERROR" <<<"$logs" | tail -8
    rollback; exit 1
  fi
  echo -n "."; sleep 2
done
echo " — timed out. Last log lines:"
docker logs --tail 25 "$SWAG" 2>&1
rollback; exit 1
