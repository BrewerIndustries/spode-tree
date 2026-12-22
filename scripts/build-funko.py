#!/usr/bin/env python3
"""Build src/data/catalogs/funko.json from the open Funko Pop dataset.

Source: https://github.com/kennymkchan/funko-pop-data (MIT, ~24k entries, scraped
from hobbyDB, last updated January 2021). Clone it, then:

    python3 scripts/build-funko.py path/to/funko_pop.json > src/data/catalogs/funko.json

Keeps Pop! vinyl figures (and Pop! Rides, Town, Moments, Deluxe…), drops tees,
pins, Pez, Pocket Pop! keychains and other non-Pop! lines. Ids are stable
("funko-" + the dataset's handle) so rebuilding keeps checkmarks attached.
Photos stay on hobbyDB and are fetched + cached by the server on first view.
"""
import json
import re
import sys

NOT_POP = {
    "Pop! Tees & Apparel", "Pop! Pins", "Pop! Pez", "Pop! and Shirt Pack", "Pop! Funko",
    "Pop! Asia",  # duplicates the region tag; real line comes from the other series
}
SKIP_IF_ANY = {"Pocket Pop!", "Pop! Pins", "Pop! Tees & Apparel", "Pop! Pez", "Funko Prototypes"}


def category(series):
    for s in series:
        if s.startswith("Pop! ") and s not in NOT_POP and s != "Pop! Vinyl":
            return s[5:]
    return "Other"


def kind(series):
    if "Chase Pieces" in series:
        return "Chase"
    for s in series:
        if "Exclusive" in s:
            return re.sub(r"^Funko\s+", "", s).replace("Exclusives", "Exclusive")
        if re.search(r"Comic[- ]Con|Comic Con|Con \d{4}|Convention|Wondercon|SDCC|NYCC|ECCC", s):
            return "Convention Exclusive"
    return "Standard"


def main(path):
    rows = json.load(open(path))
    out, seen = [], set()
    for r in rows:
        series = r.get("series") or []
        if not any(s.startswith("Pop!") for s in series):
            continue
        if SKIP_IF_ANY & set(series):
            continue
        handle = (r.get("handle") or "").strip()
        title = (r.get("title") or "").strip()
        if not handle or not title:
            continue
        cid = "funko-" + handle
        if cid in seen:
            continue
        seen.add(cid)
        extra = [s for s in series if s != "Pop! Vinyl"]
        out.append({
            "id": cid,
            "name": title,
            "collection": category(series),
            "type": kind(series),
            "image_url": r.get("imageName") or None,
            "notes": ", ".join(extra) or None,
        })
    out.sort(key=lambda e: (e["collection"], e["name"]))
    json.dump(out, sys.stdout, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main(sys.argv[1])
