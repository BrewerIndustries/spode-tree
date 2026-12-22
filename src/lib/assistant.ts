import Anthropic from "@anthropic-ai/sdk";
import { AREAS, areaByKey, itemAreas } from "./areas";
import { searchCatalog } from "./catalog";
import { getItem } from "./db";

// "Add with AI": the owner describes something (or sends a photo), Claude
// identifies it with web search, checks the catalogs for a match, and proposes
// items. Nothing is saved until the owner taps a proposal card in the app.

const MODEL = "claude-opus-5-5";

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
  history: Anthropic.Beta.BetaMessageParam[];
};

const areaList = itemAreas()
  .map((a) => `- ${a.key}: ${a.name}${a.parent ? ` (under ${areaByKey(a.parent)!.name})` : ""}. ${a.blurb} Facets: "${a.groupLabel}" and "${a.typeLabel}". ${a.kind === "catalog" ? "Has a catalog." : "No catalog: everything is added by hand."}`)
  .join("\n");

const SYSTEM = `You help Dan add things to his personal collection tracker. The collection areas are:
${areaList}

Dan will describe an item, paste a name or link, or send a photo (a bottle, a Pop! box, a piece of china). Your job:
1. Work out exactly what it is. Use web_search (and web_fetch on a promising page) to confirm the precise product name, release or edition, and the brand/series. For a photo, read every visible label detail first.
2. Pick the area. Buffalo Trace Distillery brands (Buffalo Trace, Eagle Rare, Blanton's, Weller, Van Winkle/Pappy, E.H. Taylor, Stagg, Sazerac, BTAC, Elmer T. Lee, Rock Hill Farms, Hancock's, Old Charter, Benchmark, Ancient Age, Traveller and so on) go in buffalo-trace. Penelope bottles go in penelope. Any other whiskey goes in bourbon-other.
3. For an area with a catalog, call search_catalog before proposing. If an entry is the same item, propose it with its catalog_id, keeping the catalog's name.
4. Otherwise propose a new item with a clean product name (brand + expression, no retailer filler, no size unless it identifies the product), the right facet values, and a direct image URL (a .jpg/.png/.webp of the product itself, ideally a clean product shot from the brand or a retailer) found through search results or a fetched page. Put useful facts (proof, age, release year, Pop! number, exclusive) in notes.
5. Call propose_item once per distinct item. Use status "wish" when Dan says he wants or is hunting for it, otherwise "own".

Keep chat text short: one or two sentences saying what you found and anything you're unsure about. If you can't identify it, say what you'd need (a clearer photo of the label, the back of the box). Never invent a catalog_id.`;

const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  { type: "web_search_20260318", name: "web_search", max_uses: 6 },
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 4 },
  {
    name: "search_catalog",
    description: "Search the app's catalogs for existing entries. Returns up to 12 matches with id, name, facets, and whether Dan already owns or wants it.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "Words to match, e.g. 'weller full proof' or 'darth vader 01'." },
        area: { type: "string", enum: itemAreas().filter((a) => a.kind === "catalog").map((a) => a.key), description: "Limit to one catalog." },
      },
      required: ["query", "area"],
    },
  },
  {
    name: "propose_item",
    description: "Show Dan a card for one item he can add with a tap. Call once per item.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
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
      required: ["area", "catalog_id", "name", "collection", "type", "image_url", "source_url", "notes", "status"],
    },
  },
];

function runCatalogSearch(input: { query: string; area: string }) {
  return searchCatalog(input.query, input.area).map((e) => {
    const it = getItem(e.id);
    return { id: e.id, name: e.name, [areaByKey(e.area)!.groupLabel]: e.collection, [areaByKey(e.area)!.typeLabel]: e.type, notes: e.notes ?? "", owned: !!it?.owned, wishlist: !!it?.wish };
  });
}

function toProposal(input: Record<string, unknown>): Proposal | string {
  const area = areaByKey(String(input.area));
  if (!area || area.kind === "group") return "unknown area";
  let catalogId = typeof input.catalog_id === "string" && input.catalog_id ? input.catalog_id : null;
  const existing = catalogId ? getItem(catalogId) : null;
  if (catalogId && (!existing || existing.custom)) catalogId = null;
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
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

export const assistantReady = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

export async function runAssistant(history: Anthropic.Beta.BetaMessageParam[], areaHint: string | null): Promise<AssistantReply> {
  const client = new Anthropic();
  const messages = [...history];
  const proposals: Proposal[] = [];
  const hint = areaHint && areaByKey(areaHint) ? `\n\nDan opened this from the "${areaByKey(areaHint)!.name}" page, so lean toward that area unless the item clearly belongs elsewhere.` : "";

  for (let turn = 0; turn < 10; turn++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      system: SYSTEM + hint,
      tools: TOOLS,
      messages,
    });
    messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });

    if (res.stop_reason === "refusal") {
      return { text: "I can't help with that one.", proposals, history: messages };
    }
    if (res.stop_reason === "pause_turn") continue; // long server-side search; let it carry on
    if (res.stop_reason !== "tool_use") {
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
      return { text, proposals, history: messages };
    }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      const input = (b.input ?? {}) as Record<string, unknown>;
      if (b.name === "search_catalog") {
        const hits = runCatalogSearch({ query: String(input.query ?? ""), area: String(input.area ?? "") });
        results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(hits.length ? hits : "no matches") });
      } else if (b.name === "propose_item") {
        const p = toProposal(input);
        if (typeof p === "string") results.push({ type: "tool_result", tool_use_id: b.id, content: p, is_error: true });
        else {
          proposals.push(p);
          results.push({ type: "tool_result", tool_use_id: b.id, content: "Shown to Dan as a card." });
        }
      } else {
        results.push({ type: "tool_result", tool_use_id: b.id, content: "unknown tool", is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
  return { text: "That took too many steps. Try describing it a little more specifically.", proposals, history: messages };
}

export const AREA_KEYS = AREAS.map((a) => a.key);
