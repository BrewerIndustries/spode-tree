import { AREAS, areaByKey, itemAreas } from "./areas";
import { searchCatalog } from "./catalog";
import { getItem } from "./db";
import { chat, openRouterKey, OpenRouterError, type ChatMessage, type Tool } from "./openrouter";
import { searchImages } from "./search";

// "Add with AI": the owner describes something (or sends a photo), a model
// identifies it with web search, checks the catalogs for a match, and proposes
// items. Nothing is saved until the owner taps a proposal card in the app.
//
// Models come from OpenRouter as a ladder, cheapest first. A request starts on
// the rung the app asks for (DeepSeek by default); if that model errors or times
// out it moves up a rung by itself, and the app offers "Ask a stronger model".
// Override with ASSISTANT_LADDER="vendor/model,vendor/model,..." in .env.

export type Rung = { id: string; label: string };
const DEFAULT_LADDER: Rung[] = [
  { id: "deepseek/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  { id: "anthropic/claude-sonnet-5.6", label: "Claude Sonnet 5.6" },
];

export function ladder(): Rung[] {
  const env = process.env.ASSISTANT_LADDER?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!env?.length) return DEFAULT_LADDER;
  return env.map((id) => DEFAULT_LADDER.find((r) => r.id === id) ?? { id, label: id.split("/").pop()! });
}

export type Proposal = {
  area: string;
  catalogId: string | null; // set when it matched a catalog entry
  name: string;
  collection: string;
  type: string;
  imageUrl: string | null;
  sourceUrl: string | null;
  notes: string;
  status: "own" | "wish";
  // current state of a matched catalog entry, so the card can say "already have it"
  owned?: boolean;
  wish?: boolean;
  image?: string | null;
};

export type AssistantReply = {
  text: string;
  proposals: Proposal[];
  history: ChatMessage[];
  model: string; // label of the rung that answered
  rung: number;
  ladder: Rung[];
  note?: string; // e.g. "DeepSeek V4.1 Flash failed, answered by Gemini"
};

const areaList = itemAreas()
  .map((a) => `- ${a.key}: ${a.name}${a.parent ? ` (under ${areaByKey(a.parent)!.name})` : ""}. ${a.blurb} Facets: "${a.groupLabel}" and "${a.typeLabel}". ${a.kind === "catalog" ? "Has a catalog." : "No catalog: everything is added by hand."}`)
  .join("\n");

const SYSTEM = `You help Dan add things to his personal collection tracker. The collection areas are:
${areaList}

Dan will describe an item, paste a name or link, or send a photo (a bottle, a Pop! box, a piece of china). Your job:
1. Work out exactly what it is. Use web_search (and fetch_page on a promising result) to confirm the precise product name, release or edition, and the brand/series. For a photo, read every visible label detail first.
2. Pick the area. Buffalo Trace Distillery brands (Buffalo Trace, Eagle Rare, Blanton's, Weller, Van Winkle/Pappy, E.H. Taylor, Stagg, Sazerac, BTAC, Elmer T. Lee, Rock Hill Farms, Hancock's, Old Charter, Benchmark, Ancient Age, Traveller and so on) go in buffalo-trace. Penelope bottles go in penelope. Any other whiskey goes in bourbon-other.
3. For an area with a catalog, call search_catalog before proposing. If an entry is the same item, propose it with its catalog_id, keeping the catalog's name.
4. Otherwise propose a new item with a clean product name (brand + expression, no retailer filler, no size unless it identifies the product), the right facet values, and a direct image URL (a .jpg/.png/.webp of the product itself, ideally a clean product shot from the brand or a retailer) taken from web_search results or a fetched page. Never make up a URL. Put useful facts (proof, age, release year, Pop! number, exclusive) in notes.
5. Call propose_item once per distinct item. Use status "wish" when Dan says he wants or is hunting for it, otherwise "own".

Keep chat text short: one or two sentences saying what you found and anything you're unsure about. If you can't identify it, say what you'd need (a clearer photo of the label, the back of the box). Never invent a catalog_id. Always finish by calling propose_item (or saying why you can't), never by only describing the item.`;

const fn = (name: string, description: string, parameters: Record<string, unknown>): Tool => ({ type: "function", function: { name, description, parameters } });

const TOOLS: Tool[] = [
  fn("web_search", "Search the web. Returns up to 8 results, each with page title, page URL and a product image URL found on that page.", {
    type: "object",
    properties: { query: { type: "string", description: "Search words, e.g. 'Weller Full Proof bourbon bottle'." } },
    required: ["query"],
  }),
  fn("fetch_page", "Read a web page: its title, description, main product image and the start of its text.", {
    type: "object",
    properties: { url: { type: "string" } },
    required: ["url"],
  }),
  fn("search_catalog", "Search the app's catalogs for existing entries. Returns up to 12 matches with id, name, facets, and whether Dan already owns or wants it.", {
    type: "object",
    properties: {
      query: { type: "string", description: "Words to match, e.g. 'weller full proof' or 'darth vader 01'." },
      area: { type: "string", enum: itemAreas().filter((a) => a.kind === "catalog").map((a) => a.key), description: "Which catalog." },
    },
    required: ["query", "area"],
  }),
  fn("propose_item", "Show Dan a card for one item he can add with a tap. Call once per item.", {
    type: "object",
    properties: {
      area: { type: "string", enum: itemAreas().map((a) => a.key) },
      catalog_id: { type: ["string", "null"], description: "Catalog entry id from search_catalog, or null for a new item." },
      name: { type: "string" },
      collection: { type: "string", description: "First facet: brand, series or sub-line." },
      type: { type: "string", description: "Second facet: style, release or item type." },
      image_url: { type: ["string", "null"], description: "Direct URL of a product photo, or null." },
      source_url: { type: ["string", "null"], description: "Page that confirms the item." },
      notes: { type: "string", description: "Short facts: proof, age, year, Pop! number, exclusive." },
      status: { type: "string", enum: ["own", "wish"] },
    },
    required: ["area", "name", "collection", "type", "status"],
  }),
];

function runCatalogSearch(input: { query: string; area: string }) {
  return searchCatalog(input.query, input.area).map((e) => {
    const it = getItem(e.id);
    return { id: e.id, name: e.name, [areaByKey(e.area)!.groupLabel]: e.collection, [areaByKey(e.area)!.typeLabel]: e.type, notes: e.notes ?? "", owned: !!it?.owned, wishlist: !!it?.wish };
  });
}

async function runWebSearch(query: string) {
  const hits = await searchImages(query);
  const seen = new Set<string>();
  return hits
    .filter((h) => h.page && !seen.has(h.page) && seen.add(h.page))
    .slice(0, 8)
    .map((h) => ({ title: h.title, page: h.page, image: h.image, site: h.source }));
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function fetchPage(url: string) {
  if (!/^https?:\/\//.test(url)) return { error: "not a web address" };
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(15000), redirect: "follow" });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const html = (await res.text()).slice(0, 800_000);
  const meta = (p: string) =>
    html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)`, "i"))?.[1] ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${p}["']`, "i"))?.[1] ??
    null;
  const text = html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return {
    title: meta("og:title") ?? html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() ?? "",
    description: meta("og:description") ?? meta("description") ?? "",
    image: meta("og:image") ?? meta("twitter:image") ?? null,
    text: text.slice(0, 3000),
  };
}

function toProposal(input: Record<string, unknown>): Proposal | string {
  const area = areaByKey(String(input.area));
  if (!area || area.kind === "group") return "unknown area";
  let catalogId = typeof input.catalog_id === "string" && input.catalog_id ? input.catalog_id : null;
  const existing = catalogId ? getItem(catalogId) : null;
  if (catalogId && (!existing || existing.custom)) catalogId = null;
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  if (!existing && !str("name")) return "name is required";
  return {
    area: existing?.area ?? area.key,
    catalogId,
    name: existing?.name ?? str("name").slice(0, 200),
    collection: existing?.collection ?? (str("collection") || "Other").slice(0, 60),
    type: existing?.type ?? (str("type") || "Other").slice(0, 60),
    imageUrl: /^https?:\/\//.test(str("image_url")) ? str("image_url") : null,
    sourceUrl: /^https?:\/\//.test(str("source_url")) ? str("source_url") : null,
    notes: str("notes").slice(0, 500),
    status: input.status === "wish" ? "wish" : "own",
    owned: existing?.owned,
    wish: existing?.wish,
    image: existing?.image ?? null,
  };
}

export const assistantReady = () => !!openRouterKey();

async function runTool(name: string, args: Record<string, unknown>, proposals: Proposal[]): Promise<string> {
  try {
    if (name === "search_catalog") {
      const hits = runCatalogSearch({ query: String(args.query ?? ""), area: String(args.area ?? "") });
      return JSON.stringify(hits.length ? hits : "no matches");
    }
    if (name === "web_search") return JSON.stringify(await runWebSearch(String(args.query ?? "")));
    if (name === "fetch_page") return JSON.stringify(await fetchPage(String(args.url ?? "")));
    if (name === "propose_item") {
      const p = toProposal(args);
      if (typeof p === "string") return `error: ${p}`;
      proposals.push(p);
      return "Shown to Dan as a card.";
    }
    return "error: unknown tool";
  } catch (e) {
    return `error: ${(e as Error).message}`;
  }
}

// One model, start to finish. Throws OpenRouterError when the model fails, so
// the caller can move up the ladder.
async function runOn(model: string, history: ChatMessage[], system: string) {
  const messages: ChatMessage[] = [...history];
  const proposals: Proposal[] = [];
  let cost = 0;
  for (let step = 0; step < 10; step++) {
    const res = await chat({
      model,
      messages: [{ role: "system", content: system }, ...messages],
      tools: TOOLS,
      webResults: step === 0 ? 5 : 0, // fresh web results with the first call of a turn
    });
    cost += res.cost;
    messages.push(res.message);
    const calls = res.message.tool_calls ?? [];
    if (!calls.length) {
      const text = (res.message.content ?? "").trim();
      if (!text && !proposals.length) throw new OpenRouterError(`${model}: empty reply (${res.finish || "no reason"})`, 502);
      return { text, proposals, history: messages, cost };
    }
    for (const c of calls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(c.function.arguments || "{}");
      } catch {
        messages.push({ role: "tool", tool_call_id: c.id, content: "error: arguments were not valid JSON" });
        continue;
      }
      messages.push({ role: "tool", tool_call_id: c.id, content: await runTool(c.function.name, args, proposals) });
    }
  }
  return { text: "That took too many steps. Try describing it a little more specifically.", proposals, history: messages, cost };
}

export async function runAssistant(history: ChatMessage[], areaHint: string | null, startRung = 0): Promise<AssistantReply> {
  const rungs = ladder();
  const hint = areaHint && areaByKey(areaHint) ? `\n\nDan opened this from the "${areaByKey(areaHint)!.name}" page, so lean toward that area unless the item clearly belongs elsewhere.` : "";
  const failed: string[] = [];
  let last: Error | null = null;
  for (let r = Math.max(0, Math.min(startRung, rungs.length - 1)); r < rungs.length; r++) {
    try {
      const out = await runOn(rungs[r].id, history, SYSTEM + hint);
      return {
        text: out.text,
        proposals: out.proposals,
        history: out.history,
        model: rungs[r].label,
        rung: r,
        ladder: rungs,
        note: failed.length ? `${failed.join(" and ")} didn't answer, so ${rungs[r].label} did.` : undefined,
      };
    } catch (e) {
      last = e as Error;
      // Out of credits or no key: a bigger model won't help.
      if (e instanceof OpenRouterError && (e.status === 402 || e.status === 401 || e.status === 503)) break;
      failed.push(rungs[r].label);
    }
  }
  throw last ?? new Error("no models configured");
}

export const AREA_KEYS = AREAS.map((a) => a.key);
