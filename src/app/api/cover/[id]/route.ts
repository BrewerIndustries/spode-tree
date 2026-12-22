import { createHash } from "crypto";
import { existsSync, statSync } from "fs";
import { readFile, writeFile } from "fs/promises";
import { dirname, join, resolve, sep } from "path";
import { NextRequest, NextResponse } from "next/server";
import { areaByKey } from "@/lib/areas";
import { catalogEntry } from "@/lib/catalog";
import { COVER_DIR, getDb } from "@/lib/db";

const DATA_DIR = dirname(COVER_DIR);
import { download, extFor, MIME } from "@/lib/images";
import { notFound } from "@/lib/http";
import { searchImages } from "@/lib/search";
import { enrichFromPage, getMeta } from "@/lib/enrich";

export const runtime = "nodejs";

// Photos for catalog entries that don't ship one: the entry's remote image_url
// (Funko's hobbyDB photos), or else the first good image search hit. Fetched
// once, kept in data/covers/, and served from there after that. A miss is
// remembered for a few days so scrolling doesn't hammer the search.

const RETRY_MS = 3 * 24 * 3600 * 1000;
const inflight = new Map<string, Promise<string | null>>();
let running = 0;
const queue: (() => void)[] = [];

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 3) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

const EXTS = ["jpg", "png", "webp", "gif", "avif", "none"];

function cached(hash: string): string | null {
  const hit = EXTS.map((x) => `${hash}.${x}`).find((f) => existsSync(join(COVER_DIR, f)));
  if (!hit) return null;
  if (hit.endsWith(".none") && Date.now() - statSync(join(COVER_DIR, hit)).mtimeMs > RETRY_MS) return null;
  return hit;
}

async function fetchCover(id: string, hash: string): Promise<string | null> {
  const e = catalogEntry(id)!;
  const area = areaByKey(e.area)!;
  const candidates: string[] = [];
  if (e.image_url) candidates.push(e.image_url);
  // funko.com entries: the product page has the photo (and the real name).
  if (!e.image_url && e.source_url) {
    const m = getMeta(id) ?? (await enrichFromPage(id, e.source_url));
    if (m?.image_url) candidates.push(m.image_url);
  }
  const trySearch = area.autoImage || !!process.env.BRAVE_SEARCH_API_KEY;
  for (const pass of [0, 1]) {
    if (pass === 1) {
      if (!trySearch) break;
      try {
        const q = `${area.searchHint.includes(e.collection) ? "" : e.collection + " "}${e.name} ${area.searchHint}`;
        const hits = await searchImages(q);
        candidates.push(...hits.slice(0, 5).flatMap((h) => [h.image, h.thumb]));
      } catch {
        break;
      }
    }
    while (candidates.length) {
      const u = candidates.shift()!;
      try {
        const { bytes, mime } = await download(u);
        if (bytes.length < 2500) continue; // tracking pixels, placeholders
        const file = `${hash}.${extFor(mime)}`;
        await writeFile(join(COVER_DIR, file), bytes);
        return file;
      } catch {
        // next candidate
      }
    }
  }
  await writeFile(join(COVER_DIR, `${hash}.none`), "");
  return null;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const entry = catalogEntry(id);
  if (!entry) return notFound();
  // Photos that came with a server-side catalog (POP's Today's export).
  if (entry.image_file) {
    const path = resolve(DATA_DIR, entry.image_file);
    if (path.startsWith(DATA_DIR + sep) && existsSync(path)) {
      const ext = path.split(".").pop()!.toLowerCase();
      return new NextResponse(new Uint8Array(await readFile(path)), {
        headers: { "Content-Type": MIME[ext] ?? "image/jpeg", "Cache-Control": "public, max-age=604800" },
      });
    }
  }
  getDb(); // creates data/covers on a fresh install
  // Keyed on the photo URL too, so a new or corrected image_url replaces
  // whatever an earlier search picked.
  const hash = createHash("sha1").update(entry.image_url ? `${id}|${entry.image_url}` : id).digest("hex");
  let file = cached(hash);
  if (!file) {
    let p = inflight.get(hash);
    if (!p) {
      p = slot(() => fetchCover(id, hash)).finally(() => inflight.delete(hash));
      inflight.set(hash, p);
    }
    file = (await p) ?? `${hash}.none`;
  }
  if (file.endsWith(".none")) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "public, max-age=3600" } });
  const ext = file.split(".").pop()!;
  const bytes = await readFile(join(COVER_DIR, file));
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": MIME[ext] ?? "image/jpeg", "Cache-Control": "public, max-age=604800" },
  });
}
