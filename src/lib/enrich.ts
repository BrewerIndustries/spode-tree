import { getDb } from "./db";

// funko.com sitemap entries (scripts/import-funko-sitemap.mjs) ship with a name
// guessed from the URL and no photo. The first time one is shown, the cover
// route reads its product page once and keeps the real name, fandom and photo
// here; listItems() lays these over the catalog entry.

export type Meta = { name: string | null; collection: string | null; image_url: string | null };

const FANDOM: Record<string, string> = {
  "Video Games": "Games", Games: "Games", "Movies & TV": "Movies", Movies: "Movies", Television: "Television", TV: "Television",
  "Animation & Cartoons": "Animation", "Anime & Manga": "Animation", Anime: "Animation", Music: "Rocks", Sports: "Sports",
  Marvel: "Marvel", "DC Comics": "Heroes", DC: "Heroes", "Star Wars": "Star Wars", Disney: "Disney", Pixar: "Disney",
  "Harry Potter": "Harry Potter", "Wizarding World": "Harry Potter", "Ad Icons": "Ad Icons", Pokémon: "Games",
};

function ensure() {
  getDb().exec(`CREATE TABLE IF NOT EXISTS catalog_meta (
    item_id    TEXT PRIMARY KEY,
    name       TEXT,
    collection TEXT,
    image_url  TEXT,
    fetchedAt  TEXT NOT NULL
  )`);
}

export function allMeta(): Map<string, Meta> {
  ensure();
  return new Map((getDb().prepare("SELECT item_id, name, collection, image_url FROM catalog_meta").all() as (Meta & { item_id: string })[]).map((r) => [r.item_id, r]));
}

export function getMeta(id: string): Meta | null {
  ensure();
  return (getDb().prepare("SELECT name, collection, image_url FROM catalog_meta WHERE item_id = ?").get(id) as Meta | undefined) ?? null;
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

export async function enrichFromPage(id: string, url: string): Promise<Meta | null> {
  ensure();
  let meta: Meta = { name: null, collection: null, image_url: null };
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", Accept: "text/html" },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const html = await res.text();
      const og = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1] ?? null;
      let name: string | null = null;
      let collection: string | null = null;
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        try {
          const d = JSON.parse(m[1]);
          if (d["@type"] === "Product" && typeof d.name === "string") name = decode(d.name).replace(/^Pop!\s*/i, "").trim();
          if (d["@type"] === "BreadcrumbList" && Array.isArray(d.itemListElement)) {
            const names = d.itemListElement.map((x: { item?: { name?: string } }) => x.item?.name ?? "").filter(Boolean);
            const fandom = names.length >= 3 ? names[names.length - 2] : null;
            if (fandom && fandom !== "Fandoms" && fandom !== "Funko") collection = FANDOM[fandom] ?? fandom;
          }
        } catch {
          // not JSON we understand
        }
      }
      meta = { name, collection, image_url: og };
    }
  } catch {
    // page unreachable: remember the miss so it isn't retried on every view
  }
  getDb()
    .prepare(`INSERT INTO catalog_meta (item_id, name, collection, image_url, fetchedAt) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(item_id) DO UPDATE SET name = excluded.name, collection = excluded.collection, image_url = excluded.image_url, fetchedAt = excluded.fetchedAt`)
    .run(id, meta.name, meta.collection, meta.image_url, new Date().toISOString());
  return meta;
}
