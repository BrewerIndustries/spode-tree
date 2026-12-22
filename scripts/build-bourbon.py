#!/usr/bin/env python3
"""Build src/data/catalogs/{buffalo-trace,penelope}.json from catalog/bourbon.json.

catalog/bourbon.json is hand-curated (sources in its "_sources"): one row per
expression, { area, brand, name, style, notes, status }. Ids are "bt-"/"pen-" +
a slug of brand + name, so keep names stable (rename = lost checkmark).
"image_url" is a bottle photo, from the distillery's own site where it has one
(cms.buffalotracedistillery.com, shop.penelopebourbon.com), else a retailer's
product shot. The app downloads it once into data/covers; entries without one
fall back to an image search, and "Change photo" in the app replaces a bad pick.

    python3 scripts/build-bourbon.py
"""
import json
import re

PREFIX = {"buffalo-trace": "bt-", "penelope": "pen-"}


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower().replace("'", "")).strip("-")


def main():
    src = json.load(open("catalog/bourbon.json"))
    out = {k: [] for k in PREFIX}
    for r in src["entries"]:
        area = r["area"]
        last = re.sub(r"[^a-z]", "", r["brand"].lower().split()[-1])
        if area == "penelope":
            full = f'Penelope {r["name"]}'
        elif last and last in r["name"].lower():
            full = r["name"]
        else:
            full = f'{r["brand"]} {r["name"]}'
        out[area].append({
            "id": PREFIX[area] + slug(f'{r["brand"]} {r["name"]}'),
            "name": full,
            "collection": r["brand"],
            "type": r["style"],
            "status": r.get("status", "current"),
            "notes": r.get("notes") or None,
            "image_url": r.get("image_url") or None,
        })
    for area, rows in out.items():
        ids = [r["id"] for r in rows]
        assert len(ids) == len(set(ids)), f"duplicate ids in {area}"
        with open(f"src/data/catalogs/{area}.json", "w") as f:
            json.dump(rows, f, indent=1)
            f.write("\n")
        print(area, len(rows))


if __name__ == "__main__":
    main()
