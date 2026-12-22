import { NextRequest } from "next/server";
import { assistantReady, ladder, runAssistant } from "@/lib/assistant";
import { bad, body, json } from "@/lib/http";
import { OpenRouterError, type ChatMessage, type ContentPart } from "@/lib/openrouter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export async function GET() {
  return json({ ready: assistantReady(), ladder: ladder() });
}

// { history: <previous reply's history>, text: string, image?: { data: base64, type: mime }, area?: string, rung?: number }
export async function POST(req: NextRequest) {
  if (!assistantReady()) return json({ error: "The assistant needs an OpenRouter key (OPENROUTER_API_KEY or ~/.config/jarvis/openrouter.env on the server)." }, 503);
  const b = await body(req);
  if (!b) return bad("expected a JSON object");
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 4000) : "";
  const img = b.image as { data?: unknown; type?: unknown } | undefined;
  const hasImage = !!img && typeof img.data === "string" && typeof img.type === "string" && IMAGE_TYPES.has(img.type);
  if (!text && !hasImage) return bad("say what you're adding, or attach a photo");
  const history = Array.isArray(b.history) ? (b.history as ChatMessage[]).slice(-60) : [];

  const content: ContentPart[] = [];
  if (hasImage) content.push({ type: "image_url", image_url: { url: `data:${img!.type};base64,${img!.data}` } });
  content.push({ type: "text", text: text || "What is this? Add it." });

  try {
    const rung = typeof b.rung === "number" && Number.isInteger(b.rung) ? b.rung : 0;
    const reply = await runAssistant([...history, { role: "user", content }], typeof b.area === "string" ? b.area : null, rung);
    return json(reply);
  } catch (e) {
    if (e instanceof OpenRouterError) {
      if (e.status === 402) return json({ error: "The OpenRouter balance is used up." }, 402);
      if (e.status === 401) return json({ error: "The server's OpenRouter key was rejected." }, 502);
      if (e.status === 429) return json({ error: "The models are busy, try again in a minute." }, 429);
      return json({ error: `Every model on the ladder failed. Last error: ${e.message}` }, 502);
    }
    return json({ error: (e as Error).message }, 500);
  }
}
