#!/usr/bin/env bash
# Nightly backup of Old World.
#  - Database: a compressed copy every night, the last 30 kept.
#  - Images: a snapshot every night, the last 14 kept. Snapshots are made of hard links, so an image
#    that hasn't changed takes no extra space no matter how many snapshots include it, and an image
#    deleted from the site stays recoverable until its last snapshot is pruned.
#  - Off-server (optional): set BACKUP_BUCKET in /etc/oldworld.env to copy the database and any new
#    images to Amazon S3. Images deleted from the site are not deleted from S3.
set -euo pipefail
umask 077 # new backup files readable only by their owner
STATE_DIR=/var/lib/oldworld
DEST="$STATE_DIR/backups"
BACKUP_BUCKET="$(sed -n 's/^BACKUP_BUCKET=//p' /etc/oldworld.env 2>/dev/null | head -1 || true)"
STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
mkdir -p "$DEST/db" "$DEST/uploads"
chmod 700 "$DEST" "$DEST/db" "$DEST/uploads"
chmod 600 "$DEST"/db/*.gz 2>/dev/null || true
trap 'rm -f "$STATE_DIR/data/.backup.db"' EXIT

# 1. Database (consistent copy made inside the running container)
docker exec oldworld node --no-warnings -e '
  const { DatabaseSync, backup } = require("node:sqlite");
  const db = new DatabaseSync("/data/oldworld.db", { readOnly: true });
  backup(db, "/data/.backup.db").then(() => db.close());
'
gzip -c "$STATE_DIR/data/.backup.db" > "$DEST/db/oldworld-$STAMP.db.gz"
mapfile -t OLD_DB < <(ls -1 "$DEST/db"/oldworld-*.db.gz 2>/dev/null | sort | head -n -30)
[ ${#OLD_DB[@]} -gt 0 ] && rm -f "${OLD_DB[@]}"

# 2. Images: hard-link snapshot (same disk, no extra space for unchanged files)
cp -al "$STATE_DIR/uploads" "$DEST/uploads/$STAMP"
mapfile -t OLD_SNAP < <(ls -1d "$DEST/uploads"/*/ 2>/dev/null | sort | head -n -14)
for d in "${OLD_SNAP[@]}"; do rm -rf -- "$d"; done

# 3. Archives from the old backup method held a full copy of every image each night: remove them.
find "$DEST" -maxdepth 1 -name 'oldworld-*.tar.gz' -delete

# 4. Off-server copy
if [ -n "$BACKUP_BUCKET" ]; then
  aws s3 cp "$DEST/db/oldworld-$STAMP.db.gz" "s3://$BACKUP_BUCKET/oldworld/db/oldworld-$STAMP.db.gz" --only-show-errors
  aws s3 sync "$STATE_DIR/uploads" "s3://$BACKUP_BUCKET/oldworld/uploads/" --only-show-errors
fi

echo "$(date -u) backup ok: database $(du -h "$DEST/db/oldworld-$STAMP.db.gz" | cut -f1), backups folder $(du -sh "$DEST" | cut -f1)"
