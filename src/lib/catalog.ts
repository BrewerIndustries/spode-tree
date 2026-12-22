import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { itemAreas } from "./areas";
import type { CatalogEntry } from "./types";

// Catalogs are read from disk once per process (not bundled: Funko alone is ~4 MB).
// Ids are unique across all catalogs: Spode ids are bare slugs (kept from the
// single-collection days so existing checkmarks stay attached), the rest are
// prefixed (funko-…, bt-…, pen-…).
//
// A catalog in the data directory (next to the DB, gitignored) replaces the
// shipped one. The full Funko catalog lives there: it is built from POP's Today's
// export, which was shared with Dan for personal use and must not go in this
// public repo (scripts/build-funko-popstoday.py).

const DATA_DIR = dirname(process.env.SPODE_DB_PATH ?? join(process.cwd(), "data", "spode.db"));

type Loaded = { byArea: Map<string, CatalogEntry[]>; byId: Map<string, CatalogEntry & { area: string }> };

const g = globalThis as unknown as { _catalogs?: Loaded };

function load(): Loaded {
  const byArea = new Map<string, CatalogEntry[]>();
  const byId = new Map<string, CatalogEntry & { area: string }>();
  for (const a of itemAreas()) {
    const local = join(DATA_DIR, "catalogs", `${a.key}.json`);
    const file = existsSync(local) ? local : join(process.cwd(), "src", "data", "catalogs", `${a.key}.json`);
    const list = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as CatalogEntry[]) : [];
    byArea.set(a.key, list);
    for (const e of list) byId.set(e.id, { ...e, area: a.key });
  }
  return { byArea, byId };
}

function catalogs(): Loaded {
  if (!g._catalogs) g._catalogs = load();
  return g._catalogs;
}

export const catalogFor = (area: string) => catalogs().byArea.get(area) ?? [];
export const catalogEntry = (id: string) => catalogs().byId.get(id);

// Best-effort text match over one or all catalogs, for the assistant's lookup tool.
export function searchCatalog(query: string, area?: string, limit = 12) {
  const words = query.toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const pool = area ? catalogFor(area).map((e) => ({ ...e, area })) : [...catalogs().byId.values()];
  const scored: { e: CatalogEntry & { area: string }; s: number }[] = [];
  for (const e of pool) {
    const hay = `${e.name} ${e.collection} ${e.type} ${e.notes ?? ""}`.toLowerCase();
    let s = 0;
    for (const w of words) if (hay.includes(w)) s += e.name.toLowerCase().includes(w) ? 2 : 1;
    if (s >= Math.max(2, words.length)) scored.push({ e, s });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.e);
}
