# Deploying Collections (repo: spode-tree)

The jarvis server (`dan@100.102.159.57`) runs both environments. Each is a git checkout
that pulls through a read-only deploy key (`~/.ssh/spode-tree-deploy`, host alias
`github-spode-tree`).

| Env  | Branch | Path                     | Port | Service            | URL                              |
| ---- | ------ | ------------------------ | ---- | ------------------ | -------------------------------- |
| PROD | `main` | `/opt/spode-tree`      | 4860 | `spode-tree`     | https://collections.dabrewer.dev     |
| DEV  | `dev`  | `/opt/spode-tree-dev`  | 4870 | `spode-tree-dev` | https://collections.dev.dabrewer.dev |

Each environment has its own SQLite DB at `data/spode.db (+ data/images/ for photos of pieces you add)`. Dev's `.env` holds
`JARVIS_ENV=dev`; prod's `.env` has no such line.

"✨ Add with AI" uses OpenRouter: the key comes from `OPENROUTER_API_KEY` in `.env` or
`~/.config/jarvis/openrouter.env` (shared with the other Jarvis apps). Optional
`BRAVE_SEARCH_API_KEY` gives better web image search; see `.env.example`.
The old `spode.*` hostnames 301 to `collections.*` (see nginx.conf).

## Tailnet-only

1. **DNS**: dev uses the `*.dev.dabrewer.dev` wildcard. Prod has explicit **A records
   `collections` and `spode` → `100.102.159.57`** (DNS-only). Both resolve to the Tailscale IP, so only
   tailnet devices can connect.
2. **nginx**: both server blocks carry `allow 100.64.0.0/10; allow 127.0.0.1; deny all;`, so a
   request that reaches the box any other way (for example from the LAN) gets a 403.
   The blocks are in [nginx.conf](nginx.conf).

## Native module (better-sqlite3)

The server's npm 12 blocks install scripts, so `npm install` does not compile
better-sqlite3. Both update scripts check that it loads and run `node-gyp rebuild`
in `node_modules/better-sqlite3` if not. Do the same after a Node major upgrade,
then restart the service.

## Workflow

```bash
git push origin dev
ssh dan@100.102.159.57 /opt/spode-tree-dev/deploy/update-dev.sh   # → DEV
# after an approved dev→main PR is merged:
ssh dan@100.102.159.57 /opt/spode-tree/deploy/update.sh           # → PROD
```

## First-time setup (per environment)

```bash
ssh-keygen -t ed25519 -f ~/.ssh/spode-tree-deploy -N "" -C "spode-tree deploy (jarvis-server)"
gh repo deploy-key add ~/.ssh/spode-tree-deploy.pub -R BrewerIndustries/spode-tree -t jarvis-server
# ~/.ssh/config:  Host github-spode-tree / HostName github.com / User git /
#                 IdentityFile ~/.ssh/spode-tree-deploy / IdentitiesOnly yes

sudo mkdir -p /opt/spode-tree && sudo chown dan:dan /opt/spode-tree
git clone -b main github-spode-tree:BrewerIndustries/spode-tree.git /opt/spode-tree
cd /opt/spode-tree && npm install && npm run build      # as dan, never sudo
(cd node_modules/better-sqlite3 && npx --yes node-gyp rebuild --release)   # npm 12 skips this
sudo cp deploy/spode-tree.service /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl enable --now spode-tree
# nginx: append the prod block from deploy/nginx.conf → sudo nginx -t && sudo systemctl reload nginx
# DNS (prod only): A spode → 100.102.159.57, proxied:false (Cloudflare API, token in /etc/cloudflare/credentials.ini)
```

## Funko catalog (not in git)

The full Funko catalog (~28k entries) is built from POP's Today's export, shared with
Dan for personal use. The repo is public, so it lives only in each server's data dir:

```bash
scp pops_today_all_pops.csv dan@100.102.159.57:/tmp/
rsync -a pops_images/ dan@100.102.159.57:/opt/spode-tree-dev/data/pops_images/   # ~720 MB of photos
ssh dan@100.102.159.57 'cd /opt/spode-tree-dev && python3 scripts/build-funko-popstoday.py /tmp/pops_today_all_pops.csv data/catalogs/funko.json && sudo systemctl restart spode-tree-dev'
```

Without it the app falls back to the shipped 2021 open dataset (`src/data/catalogs/funko.json`).

## Backups (Cloudflare R2)

Everything you enter lives in each environment's `data/spode.db` plus `data/images/`.
Deploys never touch it. `collections-backup.timer` runs [backup.sh](backup.sh) overnight
(about 3:30): for prod and dev it takes a safe online copy of the database, checks it,
and uploads `collections-<env>-<time>.tar.gz` to R2 under `collections/<env>/`, **only
if your data or uploaded photos changed** since the last upload. A copy of each upload
is also kept in `~/backups/collections/` for 30 days. Catalog caches (`catalog_meta`,
`data/covers`) don't count as changes and aren't backed up.

One-time setup:

1. Cloudflare dashboard → **R2** → **Create bucket** `collections-backups` (private).
   Optional: bucket → Settings → Object lifecycle rule to delete objects after, say, 365 days.
2. R2 → **Manage R2 API Tokens** → **Create API token**: permission *Object Read & Write*,
   scoped to that bucket. Keep the page open for the Access Key ID and Secret.
3. From your Mac: `ssh -t dan@100.102.159.57 /opt/spode-tree-dev/deploy/r2-setup.sh`
   and paste the account ID, bucket, key ID and secret (the secret is hidden).
   It saves `~/.config/jarvis/r2-backup.env` (mode 600) and runs a first backup.
4. Install the timer (once):

```bash
sudo cp /opt/spode-tree-dev/deploy/collections-backup.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now collections-backup.timer
systemctl list-timers collections-backup.timer      # next run
journalctl -u collections-backup -n 20              # last run's result
```

Restore: download the archive from R2 (dashboard or `~/backups/collections/`), stop the
service, put `spode.db` and `images/` back into the environment's `data/`, start it.

