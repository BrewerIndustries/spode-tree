# Collections

Dan's collection tracker, grown out of the Spode Christmas Tree inventory. One app, one
hub page, an area per collection:

| Area | Path | Catalog |
| ---- | ---- | ------- |
| Spode Christmas Tree | `/spode` | every piece, with photos (2,048 entries) |
| Funko Pop! | `/funko` | ~28k from POP's Today's export (server-only, see deploy/README); 2021 open dataset as fallback |
| Bourbon › Buffalo Trace | `/bourbon/buffalo-trace` | every Buffalo Trace Distillery brand (Weller, Van Winkle, Eagle Rare, Blanton's, E.H. Taylor, Stagg, Sazerac, …) |
| Bourbon › Penelope | `/bourbon/penelope` | Penelope's core range and series |
| Bourbon › Other bottles | `/bourbon/other` | no catalog: add any bottle by web search |

- **Checkbox on every photo** → in my collection; tap for quantity, notes and details.
- **♡ Wishlist** in every area, plus `/wishlist` across all of them. Ticking an item as
  owned takes it off the wishlist.
- **+ Add**: "✨ Ask AI" (describe it or attach a photo; a model on OpenRouter, DeepSeek first with a ladder of stronger ones, searches the web,
  checks the catalog and proposes the item to add as owned or wishlist), "Search the
  web" (image search → pick a result), or "Type it in".
- Covers for catalog entries without a shipped photo are fetched once and cached on the
  server (`data/covers/`).
- Tailnet-only, no login.

| Env  | URL                                  | Port | Branch |
| ---- | ------------------------------------ | ---- | ------ |
| PROD | https://collections.dabrewer.dev     | 4860 | `main` |
| DEV  | https://collections.dev.dabrewer.dev | 4870 | `dev`  |

The old `spode.*` hostnames redirect here. Settings (OpenRouter key and model ladder, optional
`BRAVE_SEARCH_API_KEY`) are in [.env.example](.env.example). Deploy notes:
[deploy/README.md](deploy/README.md).

## Catalog data

- `src/data/catalogs/<area>.json`, one per catalog area. Item ids are global: Spode keeps
  its original bare slugs (so existing checkmarks carry over), others are prefixed
  (`funko-`, `funko-pt-`, `bt-`, `pen-`).
- Funko: `scripts/build-funko-popstoday.py` (POP's Today export → data dir, never committed); `scripts/build-funko.py` builds the shipped fallback.
- Bourbon: hand-curated `catalog/bourbon.json` (sources listed inside) →
  `scripts/build-bourbon.py`.
- Spode: see below.

## Spode details

### Stack

Next.js 16 (App Router) · React 19 · Tailwind v4 · SQLite via better-sqlite3.

- `src/data/catalogs/spode.json` — the shipped catalog (committed). Ids are stable slugs of
  collection + name, so rebuilding the catalog keeps checkmarks attached.
- `public/items/<id>.jpg` — catalog photos, ≤640px JPEGs (committed, ~115 MB). The builder
  deletes photos of entries no longer in the catalog.
- `data/spode.db` — what you own (`owned`), your notes (`item_notes`), hand-added pieces
  (`custom_items`). `data/images/` — photos of hand-added pieces. Both server-only, gitignored.

## Updating the catalog

2,048 entries (1,946 pieces + 102 sets). Raw sources, merged in order:

- `catalog/raw.json` — round 1: spode.com + spode.co.uk.
- `catalog/round2.json` — round 2: sets with contents (Spode listings, Walmart) and vintage
  pieces from Poshmark/Chairish (original listing title kept in `notes`).
- `catalog/replacements.json` — Replacements, Ltd., ten patterns (main, Green Trim, Red Trim,
  Thick Red Wine Trim, Magenta Band, Gold Collection, Garland, Grove, Disney, Brown Gadroon),
  made by `scripts/import-replacements.py` from an in-browser scrape. It drops pieces already in
  the other two files, "- Set of N" multipacks, Replacements' "HC" handcrafted items, paper
  goods and loose spare parts. Replacements sets come without contents (add them in the app).

### Re-importing from Replacements

Replacements answers scripts (curl, Node fetch) with a Cloudflare 403, for both pages and
`images.replacements.com`, but loads normally in a real browser. The 2026-11-03 import ran
in the Claude desktop app's browser pane:

1. On a `www.replacements.com` page, `fetch()` each pattern's `/c/<id>?page=N` (100 listings
   a page, cards are `.product-photo[data-webid]`), group by piece name, and save the rows as
   JSON (`{pattern, name, sizes, img, webid, listings}`) via a blob download.
2. Navigate to a direct image URL (`https://images.replacements.com/<path>`, **not** the
   `/cdn-cgi/image/` one, whose CSP blocks loading anything else), `fetch()` each image path
   same-origin, shrink to 480px on a canvas, and download base64 bundles. Chrome blocks
   repeated scripted downloads, so each bundle is saved by clicking a button.
3. Unpack the bundles to one JPEG per path (non-alphanumerics → `_`), then:

```bash
python3 scripts/import-replacements.py rows.json catalog/raw.json catalog/round2.json > catalog/replacements.json
LOCAL_IMAGES=path/to/unpacked npm run catalog -- catalog/raw.json catalog/round2.json catalog/replacements.json
```

Raw files are arrays of `{ name, collection, type, sku?, image_url?, source_url?, status?,
notes?, is_set?, components?: [{ name, qty }] }`; build with:

```bash
npm run catalog -- catalog/raw.json catalog/round2.json catalog/replacements.json   # writes src/data/catalogs/spode.json + downloads new photos (macOS sips)
```

Set contents are copied into the DB once per set (`seeded_sets`); after that the owner's
edits in the app win, so changing a set's components in the catalog won't override them.

Renaming a piece changes its id, which drops its checkmark — prefer adding over renaming.

## Develop

```bash
npm install
npm run dev        # http://localhost:4870
```

Deploying: see [deploy/README.md](deploy/README.md).
