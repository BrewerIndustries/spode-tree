// Web image search for "search to add" and for finding photos of catalog
// entries that ship without one. Google closed its Custom Search API to new
// users (it shuts down in 2027), so:
//   1. Brave Search API, when BRAVE_SEARCH_API_KEY is set (free tier is plenty);
//   2. otherwise DuckDuckGo's image endpoint, which needs no key but is
//      unofficial and can rate-limit.

export type ImageResult = {
  title: string;
  image: string; // full-size image URL
  thumb: string; // small preview, safe to hotlink in the browser
  page: string; // page it came from
  source: string; // site name
};

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function brave(q: string, key: string): Promise<ImageResult[]> {
  const url = `https://api.search.brave.com/res/v1/images/search?${new URLSearchParams({ q, count: "30", safesearch: "strict" })}`;
  const res = await fetch(url, { headers: { Accept: "application/json", "X-Subscription-Token": key }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Brave search failed (${res.status})`);
  const data = (await res.json()) as { results?: { title?: string; url?: string; source?: string; thumbnail?: { src?: string }; properties?: { url?: string } }[] };
  return (data.results ?? [])
    .map((r) => ({
      title: r.title ?? "",
      image: r.properties?.url ?? r.thumbnail?.src ?? "",
      thumb: r.thumbnail?.src ?? r.properties?.url ?? "",
      page: r.url ?? "",
      source: r.source ?? hostOf(r.url),
    }))
    .filter((r) => r.image);
}

async function duck(q: string): Promise<ImageResult[]> {
  const page = await fetch(`https://duckduckgo.com/?${new URLSearchParams({ q, iax: "images", ia: "images" })}`, {
    headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000),
  });
  const html = await page.text();
  const vqd = html.match(/vqd=["']?([\d-]+)["']?/)?.[1];
  if (!vqd) throw new Error("image search is unavailable right now");
  const res = await fetch(`https://duckduckgo.com/i.js?${new URLSearchParams({ l: "us-en", o: "json", q, vqd, f: ",,,,,", p: "1" })}`, {
    headers: { "User-Agent": UA, Referer: "https://duckduckgo.com/", Accept: "application/json" }, signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`image search failed (${res.status})`);
  const data = (await res.json()) as { results?: { title?: string; image?: string; thumbnail?: string; url?: string; source?: string }[] };
  return (data.results ?? [])
    .slice(0, 30)
    .map((r) => ({ title: r.title ?? "", image: r.image ?? "", thumb: r.thumbnail ?? r.image ?? "", page: r.url ?? "", source: hostOf(r.url) }))
    .filter((r) => r.image);
}

function hostOf(u?: string): string {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

export async function searchImages(q: string): Promise<ImageResult[]> {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  const key = process.env.BRAVE_SEARCH_API_KEY;
  if (key) {
    try {
      return await brave(query, key);
    } catch {
      // fall through to the keyless search
    }
  }
  return duck(query);
}

export const searchProvider = () => (process.env.BRAVE_SEARCH_API_KEY ? "Brave" : "DuckDuckGo");
