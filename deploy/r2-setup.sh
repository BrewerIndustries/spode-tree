#!/usr/bin/env bash
# One-time: store the Cloudflare R2 key for the overnight backup, without it
# ever showing on screen or in shell history, then run a first backup.
#   ssh -t dan@100.102.159.57 /opt/spode-tree-dev/deploy/r2-setup.sh
set -euo pipefail
CONF="$HOME/.config/jarvis/r2-backup.env"
mkdir -p "$(dirname "$CONF")"
read -rp  "Cloudflare account ID: " acct
read -rp  "R2 bucket name [collections-backups]: " bucket
read -rp  "R2 Access Key ID: " kid
read -rsp "R2 Secret Access Key (hidden): " secret; echo
umask 077
printf 'R2_ACCOUNT_ID=%s\nR2_BUCKET=%s\nR2_ACCESS_KEY_ID=%s\nR2_SECRET_ACCESS_KEY=%s\n' \
  "$acct" "${bucket:-collections-backups}" "$kid" "$secret" > "$CONF"
chmod 600 "$CONF"
echo "Saved to $CONF. Running a first backup…"
rm -f "$HOME/.local/state/collections-backup/"*.fp
"$(dirname "$0")/backup.sh"
