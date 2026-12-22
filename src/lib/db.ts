import Database from "better-sqlite3";
import { mkdirSync } from "fs";
import { dirname, join } from "path";
import { createHash, randomUUID } from "crypto";
import { areaByKey, itemAreas } from "./areas";
import { catalogEntry, catalogFor } from "./catalog";
import { allMeta, getMeta, type Meta } from "./enrich";
import type { CatalogEntry, Component, Item } from "./types";

// Same file as the single-collection Spode app, so prod keeps its data.
const DB_PATH = process.env.SPODE_DB_PATH ?? join(process.cwd(), "data", "spode.db");
export const IMAGE_DIR = join(dirname(DB_PATH), "images");
export const COVER_DIR = join(dirname(DB_PATH), "covers");

const globalForDb = globalThis as unknown as { _spodeDb?: Database.Database };

function init(): Database.Database {
  mkdirSync(dirname(DB_PATH), { recursive: true });
  mkdirSync(IMAGE_DIR, { recursive: true });
  mkdirSync(COVER_DIR, { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(`
    -- What the owner has. Keyed by catalog id or custom_items.id; a row means owned.
    CREATE TABLE IF NOT EXISTS owned (
      item_id   TEXT PRIMARY KEY,
      qty       INTEGER NOT NULL DEFAULT 1,
      note      TEXT NOT NULL DEFAULT '',
      updatedAt TEXT NOT NULL
    );
    -- Things missing from the shipped catalogs (or the whole of a search-only
    -- area such as "other bourbon"), added by hand, by web search or by the assistant.
    CREATE TABLE IF NOT EXISTS custom_items (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      collection TEXT NOT NULL,
      type       TEXT NOT NULL,
      image      TEXT,
      notes      TEXT NOT NULL DEFAULT '',
      createdAt  TEXT NOT NULL
    );
    -- What each set contains. Seeded once per set from the catalog, then the
    -- owner's edits win (seeded_sets remembers which sets were seeded).
    CREATE TABLE IF NOT EXISTS set_components (
      set_id  TEXT NOT NULL,
      item_id TEXT NOT NULL,
      qty     INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (set_id, item_id)
    );
    CREATE TABLE IF NOT EXISTS seeded_sets (set_id TEXT PRIMARY KEY);
    -- Notes survive un-checking (wishlist hints, a price to watch for).
    CREATE TABLE IF NOT EXISTS item_notes (
      item_id TEXT PRIMARY KEY,
      note    TEXT NOT NULL
    );
    -- Wanted. Getting the thing (owned) takes it off the list.
    CREATE TABLE IF NOT EXISTS wishlist (
      item_id TEXT PRIMARY KEY,
      addedAt TEXT NOT NULL
    );
    -- Blanton's horse-and-jockey stoppers: which of the eight letters
    -- (B-L-A-N-T-O-N-S) the owner has, as an 8-character 0/1 mask.
    CREATE TABLE IF NOT EXISTS stoppers (
      item_id TEXT PRIMARY KEY,
      letters TEXT NOT NULL
    );
    -- A photo the owner picked for a catalog entry, replacing the shipped one.
    CREATE TABLE IF NOT EXISTS image_overrides (
      item_id TEXT PRIMARY KEY,
      image   TEXT NOT NULL
    );
  `);
  const cols = (db.prepare("PRAGMA table_info(custom_items)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("is_set")) db.exec("ALTER TABLE custom_items ADD COLUMN is_set INTEGER NOT NULL DEFAULT 0");
  // Everything added before collections existed was Spode.
  if (!cols.includes("area")) db.exec("ALTER TABLE custom_items ADD COLUMN area TEXT NOT NULL DEFAULT 'spode'");
  return db;
}

function seedSets(db: Database.Database) {
  const seeded = db.prepare("SELECT 1 FROM seeded_sets WHERE set_id = ?");
  const mark = db.prepare("INSERT INTO seeded_sets (set_id) VALUES (?)");
  const add = db.prepare("INSERT OR IGNORE INTO set_components (set_id, item_id, qty) VALUES (?, ?, ?)");
  db.transaction(() => {
    for (const a of itemAreas()) {
      for (const c of catalogFor(a.key)) {
        if (!c.is_set || seeded.get(c.id)) continue;
        for (const comp of c.components ?? []) if (catalogEntry(comp.id)) add.run(c.id, comp.id, comp.qty);
        mark.run(c.id);
      }
    }
  })();
}

let setsSeeded = false;

export function getDb(): Database.Database {
  if (!globalForDb._spodeDb) globalForDb._spodeDb = init();
  if (!setsSeeded) {
    seedSets(globalForDb._spodeDb);
    setsSeeded = true;
  }
  return globalForDb._spodeDb;
}

type CustomRow = { id: string; name: string; collection: string; type: string; image: string | null; notes: string; is_set: number; area: string };

// Photo a catalog entry shows: the owner's pick, the shipped one, or a remote
// one through the caching cover route (which can also find one by search).
function catalogImage(e: CatalogEntry, area: string, override?: string): string | null {
  if (override) return override;
  if (e.image) return e.image;
  if (e.image_file || e.image_url || e.source_url || areaByKey(area)?.autoImage) {
    // ?v= changes with the photo URL so browsers drop a cached older pick.
    const v = e.image_url ? `?v=${createHash("sha1").update(e.image_url).digest("hex").slice(0, 8)}` : "";
    return `/api/cover/${encodeURIComponent(e.id)}${v}`;
  }
  return null;
}

type State = {
  owned: Map<string, number>;
  notes: Map<string, string>;
  wish: Set<string>;
  stoppers: Map<string, string>;
  overrides: Map<string, string>;
  meta: Map<string, Meta>;
  comps: Map<string, Component[]>;
};

function state(db: Database.Database, ids?: string[]): State {
  // ids narrows the lookups for one-item reads; full reads load everything.
  const where = ids ? ` WHERE item_id IN (${ids.map(() => "?").join(",") || "''"})` : "";
  const args = ids ?? [];
  const comps = new Map<string, Component[]>();
  const compWhere = ids ? ` WHERE set_id IN (${ids.map(() => "?").join(",") || "''"})` : "";
  for (const r of db.prepare(`SELECT set_id, item_id, qty FROM set_components${compWhere} ORDER BY rowid`).all(...args) as { set_id: string; item_id: string; qty: number }[]) {
    comps.set(r.set_id, [...(comps.get(r.set_id) ?? []), { id: r.item_id, qty: r.qty }]);
  }
  return {
    owned: new Map((db.prepare(`SELECT item_id, qty FROM owned${where}`).all(...args) as { item_id: string; qty: number }[]).map((r) => [r.item_id, r.qty])),
    notes: new Map((db.prepare(`SELECT item_id, note FROM item_notes${where}`).all(...args) as { item_id: string; note: string }[]).map((r) => [r.item_id, r.note])),
    wish: new Set((db.prepare(`SELECT item_id FROM wishlist${where}`).all(...args) as { item_id: string }[]).map((r) => r.item_id)),
    stoppers: new Map((db.prepare(`SELECT item_id, letters FROM stoppers${where}`).all(...args) as { item_id: string; letters: string }[]).map((r) => [r.item_id, r.letters])),
    overrides: new Map((db.prepare(`SELECT item_id, image FROM image_overrides${where}`).all(...args) as { item_id: string; image: string }[]).map((r) => [r.item_id, r.image])),
    meta: ids ? new Map(ids.flatMap((id) => { const m = getMeta(id); return m ? [[id, m] as [string, Meta]] : []; })) : allMeta(),
    comps,
  };
}

type Base = Omit<Item, "owned" | "qty" | "note" | "components" | "wish" | "stoppers">;

// Blanton's bottles carry one of eight lettered stoppers; collectors chase the set.
export const STOPPER_LETTERS = "BLANTONS";
export const hasStoppers = (b: { area: string; collection: string; name: string }) =>
  b.area.startsWith("buffalo-trace") || b.area === "bourbon-other" ? /blanton/i.test(b.collection + " " + b.name) : false;

function merge(s: State, base: Base): Item {
  return {
    ...base,
    components: s.comps.get(base.id) ?? [],
    isSet: base.isSet || s.comps.has(base.id),
    owned: s.owned.has(base.id),
    qty: s.owned.get(base.id) ?? 0,
    note: s.notes.get(base.id) ?? "",
    wish: s.wish.has(base.id),
    stoppers: hasStoppers(base) ? (s.stoppers.get(base.id) ?? "00000000") : undefined,
  };
}

function fromCatalog(s: State, c: CatalogEntry, area: string): Item {
  const m = s.meta.get(c.id);
  return merge(s, {
    id: c.id, area, name: m?.name || c.name, collection: m?.collection || c.collection, type: c.type, sku: c.sku ?? null, year: c.year ?? null,
    image: catalogImage(c, area, s.overrides.get(c.id)), status: c.status ?? "unknown",
    notes: c.notes ?? "", custom: false, isSet: !!c.is_set,
  });
}

function fromCustom(s: State, c: CustomRow): Item {
  return merge(s, {
    id: c.id, area: c.area, name: c.name, collection: c.collection, type: c.type, sku: null, year: null,
    image: c.image, status: "unknown", notes: c.notes, custom: true, isSet: !!c.is_set,
  });
}

// Everything in one area: its catalog plus what was added by hand.
export function listItems(area: string): Item[] {
  const db = getDb();
  const s = state(db);
  const custom = db.prepare("SELECT * FROM custom_items WHERE area = ? ORDER BY createdAt").all(area) as CustomRow[];
  return [...catalogFor(area).map((c) => fromCatalog(s, c, area)), ...custom.map((c) => fromCustom(s, c))];
}

export function getItem(id: string): Item | null {
  const db = getDb();
  const s = state(db, [id]);
  const c = catalogEntry(id);
  if (c) return fromCatalog(s, c, c.area);
  const row = db.prepare("SELECT * FROM custom_items WHERE id = ?").get(id) as CustomRow | undefined;
  return row ? fromCustom(s, row) : null;
}

export const itemExists = (id: string) => !!catalogEntry(id) || !!getDb().prepare("SELECT 1 FROM custom_items WHERE id = ?").get(id);

// Only the items that are owned or wished for, across areas (hub + wishlist page).
export function listTracked(): Item[] {
  const db = getDb();
  const s = state(db);
  const ids = new Set([...s.owned.keys(), ...s.wish]);
  const out: Item[] = [];
  for (const id of ids) {
    const c = catalogEntry(id);
    if (c) out.push(fromCatalog(s, c, c.area));
  }
  for (const c of db.prepare("SELECT * FROM custom_items").all() as CustomRow[]) {
    if (ids.has(c.id)) out.push(fromCustom(s, c));
  }
  return out;
}

export type AreaStats = { have: number; total: number; wish: number; added: number };

// Per-area counts for the hub tiles. "have" counts direct ownership plus pieces
// held through owned sets, matching the area page's progress bar.
export function areaStats(): Record<string, AreaStats> {
  const db = getDb();
  const s = state(db);
  const custom = db.prepare("SELECT id, area, is_set FROM custom_items").all() as { id: string; area: string; is_set: number }[];
  const out: Record<string, AreaStats> = {};
  for (const a of itemAreas()) {
    const cat = catalogFor(a.key);
    const mine = custom.filter((c) => c.area === a.key);
    const via = new Set<string>();
    for (const [setId, comps] of s.comps) if (s.owned.has(setId)) for (const c of comps) via.add(c.id);
    const singles = [...cat.filter((c) => !c.is_set).map((c) => c.id), ...mine.filter((c) => !c.is_set && !s.comps.has(c.id)).map((c) => c.id)];
    const all = [...cat.map((c) => c.id), ...mine.map((c) => c.id)];
    out[a.key] = {
      have: singles.filter((id) => s.owned.has(id) || via.has(id)).length,
      total: singles.length,
      wish: all.filter((id) => s.wish.has(id) && !s.owned.has(id)).length,
      added: mine.length,
    };
  }
  return out;
}

export function setOwned(id: string, owned: boolean, qty?: number) {
  const db = getDb();
  if (!owned) {
    db.prepare("DELETE FROM owned WHERE item_id = ?").run(id);
    return;
  }
  const n = Math.max(1, Math.min(999, Math.floor(qty ?? 1)));
  db.transaction(() => {
    db.prepare(
      `INSERT INTO owned (item_id, qty, updatedAt) VALUES (?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET qty = ${qty === undefined ? "qty" : "excluded.qty"}, updatedAt = excluded.updatedAt`,
    ).run(id, n, new Date().toISOString());
    db.prepare("DELETE FROM wishlist WHERE item_id = ?").run(id);
  })();
}

export function setWish(id: string, wish: boolean) {
  const db = getDb();
  if (wish) db.prepare("INSERT OR IGNORE INTO wishlist (item_id, addedAt) VALUES (?, ?)").run(id, new Date().toISOString());
  else db.prepare("DELETE FROM wishlist WHERE item_id = ?").run(id);
}

export function setStoppers(id: string, letters: string) {
  const db = getDb();
  if (!/[1]/.test(letters)) db.prepare("DELETE FROM stoppers WHERE item_id = ?").run(id);
  else db.prepare("INSERT INTO stoppers (item_id, letters) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET letters = excluded.letters").run(id, letters);
}

export function setNote(id: string, note: string) {
  const db = getDb();
  const text = note.trim().slice(0, 2000);
  if (!text) db.prepare("DELETE FROM item_notes WHERE item_id = ?").run(id);
  else db.prepare("INSERT INTO item_notes (item_id, note) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET note = excluded.note").run(id, text);
}

// Returns the image it replaced (to delete from disk), or null if there was none.
export function setImage(id: string, image: string): string | null {
  const db = getDb();
  if (catalogEntry(id)) {
    const old = db.prepare("SELECT image FROM image_overrides WHERE item_id = ?").get(id) as { image: string } | undefined;
    db.prepare("INSERT INTO image_overrides (item_id, image) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET image = excluded.image").run(id, image);
    return old?.image ?? null;
  }
  const old = db.prepare("SELECT image FROM custom_items WHERE id = ?").get(id) as { image: string | null } | undefined;
  db.prepare("UPDATE custom_items SET image = ? WHERE id = ?").run(image, id);
  return old?.image ?? null;
}

export function addCustom(input: { area: string; name: string; collection: string; type: string; notes: string; image: string | null; isSet: boolean }, id = randomUUID()) {
  getDb()
    .prepare("INSERT INTO custom_items (id, area, name, collection, type, image, notes, is_set, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, input.area, input.name, input.collection, input.type, input.image, input.notes, input.isSet ? 1 : 0, new Date().toISOString());
  return id;
}

export function deleteCustom(id: string): string | null {
  const db = getDb();
  const row = db.prepare("SELECT image FROM custom_items WHERE id = ?").get(id) as { image: string | null } | undefined;
  if (!row) return null;
  db.transaction(() => {
    db.prepare("DELETE FROM custom_items WHERE id = ?").run(id);
    db.prepare("DELETE FROM owned WHERE item_id = ?").run(id);
    db.prepare("DELETE FROM item_notes WHERE item_id = ?").run(id);
    db.prepare("DELETE FROM wishlist WHERE item_id = ?").run(id);
    db.prepare("DELETE FROM set_components WHERE set_id = ? OR item_id = ?").run(id, id);
  })();
  return row.image ?? "";
}

// Replace a set's contents. Unknown ids, other areas, the set itself and other sets are dropped.
export function setComponents(setId: string, components: Component[]) {
  const db = getDb();
  const set = getItem(setId);
  if (!set) return;
  const items = new Map(listItems(set.area).map((i) => [i.id, i]));
  const add = db.prepare("INSERT INTO set_components (set_id, item_id, qty) VALUES (?, ?, ?)");
  db.transaction(() => {
    db.prepare("DELETE FROM set_components WHERE set_id = ?").run(setId);
    db.prepare("INSERT OR IGNORE INTO seeded_sets (set_id) VALUES (?)").run(setId);
    const seen = new Set<string>();
    for (const c of components) {
      const it = items.get(c.id);
      if (!it || c.id === setId || it.isSet || seen.has(c.id)) continue;
      seen.add(c.id);
      add.run(setId, c.id, Math.max(1, Math.min(99, Math.floor(c.qty))));
    }
  })();
}
