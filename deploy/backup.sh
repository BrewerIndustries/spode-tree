#!/usr/bin/env bash
# Overnight backup of what you've entered in Collections (checkmarks, wishlist,
# notes, stopper letters, added items, uploaded photos) to Cloudflare R2.
# Each environment is uploaded only when its data changed since the last
# upload. Runs from collections-backup.timer; safe to run by hand:
#   /opt/spode-tree/deploy/backup.sh          (or the -dev copy)
#
# Needs ~/.config/jarvis/r2-backup.env with R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
# R2_SECRET_ACCESS_KEY and R2_BUCKET (see deploy/README.md, "Backups").
set -euo pipefail

CONF="${R2_BACKUP_CONF:-$HOME/.config/jarvis/r2-backup.env}"
STATE="$HOME/.local/state/collections-backup"
LOCAL="$HOME/backups/collections"
KEEP_LOCAL_DAYS="${KEEP_LOCAL_DAYS:-30}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"

# shellcheck disable=SC1090
source "$CONF"
: "${R2_ACCOUNT_ID:?} ${R2_ACCESS_KEY_ID:?} ${R2_SECRET_ACCESS_KEY:?} ${R2_BUCKET:?}"
mkdir -p "$STATE" "$LOCAL"
ts="$(date -u +%Y%m%d-%H%M%SZ)"
failed=0

for spec in prod:/opt/spode-tree dev:/opt/spode-tree-dev; do
  env="${spec%%:*}" dir="${spec#*:}"
  db="$(grep -s '^SPODE_DB_PATH=' "$dir/.env" | cut -d= -f2- || true)"
  db="${db:-$dir/data/spode.db}"
  data="$(dirname "$db")"
  if [ ! -f "$db" ]; then echo "$env: no database at $db, skipped"; continue; fi

  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  if ! fp_db="$(node "$HERE/scripts/backup-snapshot.cjs" "$dir" "$db" "$tmp/spode.db")"; then
    echo "$env: snapshot FAILED"; failed=1; rm -rf "$tmp"; continue
  fi
  # Uploaded photos: names, sizes and times are enough to notice a change.
  fp_img="$( (cd "$data" && find images -type f -printf '%p %s %T@\n' 2>/dev/null | sort) | sha256sum | cut -c1-64)"
  fp="$fp_db $fp_img"
  if [ "$fp" = "$(cat "$STATE/$env.fp" 2>/dev/null)" ]; then
    echo "$env: no changes since the last backup"; rm -rf "$tmp"; continue
  fi

  file="collections-$env-$ts.tar.gz"
  parts=(-C "$tmp" spode.db)
  [ -d "$data/images" ] && parts+=(-C "$data" images)
  tar -czf "$tmp/$file" "${parts[@]}"

  url="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com/$R2_BUCKET/collections/$env/$file"
  if curl -sS --fail --retry 3 --aws-sigv4 "aws:amz:auto:s3" \
       --user "$R2_ACCESS_KEY_ID:$R2_SECRET_ACCESS_KEY" \
       -H "x-amz-content-sha256: UNSIGNED-PAYLOAD" \
       -T "$tmp/$file" "$url" -o /dev/null; then
    cp "$tmp/$file" "$LOCAL/"
    echo "$fp" > "$STATE/$env.fp"
    echo "$env: uploaded $file ($(du -h "$tmp/$file" | cut -f1))"
  else
    echo "$env: upload FAILED, will retry next run"; failed=1
  fi
  rm -rf "$tmp"
done

find "$LOCAL" -name 'collections-*.tar.gz' -mtime +"$KEEP_LOCAL_DAYS" -delete
exit "$failed"
