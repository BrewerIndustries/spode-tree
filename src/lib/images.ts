import { writeFile, unlink } from "fs/promises";
import { basename, join } from "path";
import { randomUUID } from "crypto";
import { IMAGE_DIR } from "./db";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
};
export const MIME: Record<string, string> = Object.fromEntries(
  Object.entries(EXT).map(([m, e]) => [e, m]),
);
const MAX_BYTES = 8 * 1024 * 1024;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export const extFor = (mime: string) => EXT[mime];

// Sniff the real type: some hosts send images as application/octet-stream.
function sniff(b: Buffer, declared: string): string {
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (b.subarray(0, 3).toString() === "GIF") return "image/gif";
  if (b.subarray(4, 12).toString().startsWith("ftypavi")) return "image/avif";
  return declared;
}

export async function download(url: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!/^https?:\/\//i.test(url)) throw new Error("image URL must start with http(s)://");
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`image download failed (${res.status})`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("image too large (8 MB max)");
  const mime = sniff(bytes, (res.headers.get("content-type") ?? "").split(";")[0].trim());
  if (!EXT[mime]) throw new Error("that link isn't an image");
  return { bytes, mime };
}

// Images live on the app's own disk, never hotlinked: retailer URLs rot.
async function store(bytes: Buffer, mime: string): Promise<string> {
  const ext = EXT[mime];
  if (!ext) throw new Error("unsupported image type");
  if (bytes.length > MAX_BYTES) throw new Error("image too large (8 MB max)");
  const file = `${randomUUID()}.${ext}`;
  await writeFile(join(IMAGE_DIR, file), bytes);
  return `/api/images/${file}`;
}

// Tries each URL in turn (full image, then its thumbnail) and keeps the first that works.
export async function storeFromUrl(...urls: string[]): Promise<string> {
  let last: Error = new Error("no image URL");
  for (const u of urls.filter(Boolean)) {
    try {
      const { bytes, mime } = await download(u);
      return await store(bytes, mime);
    } catch (e) {
      last = e as Error;
    }
  }
  throw last;
}

export async function storeFromFile(file: File): Promise<string> {
  const bytes = Buffer.from(await file.arrayBuffer());
  return store(bytes, sniff(bytes, file.type));
}

export async function storeFromBase64(data: string, mime: string): Promise<string> {
  const bytes = Buffer.from(data, "base64");
  return store(bytes, sniff(bytes, mime));
}

export async function removeStored(url: string) {
  if (!url.startsWith("/api/images/")) return;
  await unlink(join(IMAGE_DIR, basename(url))).catch(() => {});
}
