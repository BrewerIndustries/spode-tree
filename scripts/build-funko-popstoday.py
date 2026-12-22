#!/usr/bin/env python3
"""Build the full Funko catalog from POP's Today's export.

POP's Today shared its catalog export (pops_today_all_pops.csv) with Dan for
personal use. It must NOT be committed: this repo is public. The output goes to
the data directory, which is gitignored and which src/lib/catalog.ts prefers
over the shipped (2021 open dataset) src/data/catalogs/funko.json.

    python3 scripts/build-funko-popstoday.py ~/Downloads/pops_today_all_pops.csv [data/catalogs/funko.json]

Copy the export's pops_images/ folder into the data dir too (data/pops_images/);
the server serves those photos directly.

Ids are "funko-pt-<category>-<slug>" from the POP's Today page URL, so they stay
stable when a newer export is imported. Photos are fetched once by the server and
cached in data/covers/.
"""
import csv, html, json, os, re, sys
from urllib.parse import urlparse

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else "data/catalogs/funko.json"
SKIP = {"Digital"}  # NFT releases, nothing to put on a shelf

def kind(name):
    v = re.findall(r"\(([^)]+)\)", name)
    if "Chase" in v: return "Chase"
    if any(x.startswith(('6"', '9"')) for x in v): return 'Super 6"'
    if any(x.startswith('10"') for x in v): return 'Jumbo 10"'
    if "PLUS" in v: return "Pop! Plus"
    return "Standard"

rows, seen = [], set()
with open(src, encoding="utf-8-sig") as f:
    for r in csv.DictReader(f):
        cat = (r.get("Category") or "").strip()
        if not r.get("POP URL") or cat in SKIP: continue
        path = urlparse(r["POP URL"]).path.strip("/")
        pid = "funko-pt-" + re.sub(r"[^a-z0-9]+", "-", path.lower()).strip("-")
        if pid in seen: continue
        seen.add(pid)
        name = html.unescape(r["Name"]).strip()
        year = (r.get("Release Year") or "").strip()
        rows.append({
            "id": pid, "name": name, "collection": cat or "Other", "type": kind(name),
            "sku": (r.get("Number") or "").strip() or None,
            # pops_images/... from the export, copied to the data dir next to the
            # catalog; the remote URL is the fallback if a file is missing.
            "image_file": (r.get("Picture") or "").strip() or None,
            "image_url": r.get("Picture URL") or None,
            "source_url": r["POP URL"],
            "year": int(year) if year.isdigit() else None,
        })

rows = [{k: v for k, v in e.items() if v} for e in rows]
rows.sort(key=lambda e: (e["collection"], e["name"]))
os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
with open(out, "w") as f: json.dump(rows, f, separators=(",", ":"), ensure_ascii=False)
print(f"{len(rows)} entries, {len({e['collection'] for e in rows})} categories → {out}")
