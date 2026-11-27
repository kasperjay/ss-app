#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/stacks/spectral-soundworks
backup_root=/mnt/backups/homelab-apps/spectral-soundworks
stamp=$(date -u +%Y%m%dT%H%M%SZ)
snapshot="$backup_root/snapshot-$stamp"
temporary="$backup_root/.incomplete-$stamp"

mkdir -p "$temporary/uploads" "$temporary/post-images"
container=$(cd "$root" && docker compose --env-file .deploy.env ps -q db)
if [[ -z "$container" ]]; then
  echo "Spectral Soundworks database is not running" >&2
  exit 1
fi
docker exec "$container" pg_dump -U postgres -d spectral --format=custom --no-owner --no-acl > "$temporary/database.dump"
test -s "$temporary/database.dump"
rsync -a "$root/data/uploads/" "$temporary/uploads/"
rsync -a "$root/data/post-images/" "$temporary/post-images/"
mv "$temporary" "$snapshot"
echo "Saved $snapshot"
