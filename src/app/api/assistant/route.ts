import Anthropic from "@anthropic-ai/sdk";
import { NextRequest } from "next/server";
import { assistantReady, runAssistant } from "@/lib/assistant";
import { bad, body, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

// { history: <previous reply's history>, text: string, image?: { data: base64, type: mime }, area?: string }
export async function POST(req: NextRequest) {
  if (!assistantReady()) return json({ error: "The assistant needs ANTHROPIC_API_KEY in the server's .env." }, 503);
  const b = await body(req);
  if (!b) return bad("expected a JSON object");
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 4000) : "";
  const img = b.image as { data?: unknown; type?: unknown } | undefined;
  const hasImage = !!img && typeof img.data === "string" && typeof img.type === "string" && IMAGE_TYPES.has(img.type);
  if (!text && !hasImage) return bad("say what you're adding, or attach a photo");
  const history = Array.isArray(b.history) ? (b.history as Anthropic.Beta.BetaMessageParam[]).slice(-40) : [];

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (hasImage) {
    content.push({ type: "image", source: { type: "base64", media_type: img!.type as "image/jpeg", data: img!.data as string } });
  }
  content.push({ type: "text", text: text || "What is this? Add it." });

  try {
    const reply = await runAssistant([...history, { role: "user", content }], typeof b.area === "string" ? b.area : null);
    return json(reply);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "The assistant is busy, try again in a minute." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "The server's Anthropic API key was rejected." }, 502);
    if (e instanceof Anthropic.APIError) return json({ error: `Assistant error (${e.status}): ${e.message}` }, 502);
    return json({ error: (e as Error).message }, 500);
  }
}
