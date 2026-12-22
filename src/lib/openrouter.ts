import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// OpenRouter, set up the same way as the other Jarvis apps: plain OpenAI-style
// chat completions, one key. Key lookup (first hit wins, never logged): env
// OPENROUTER_API_KEY, then ~/.config/jarvis/openrouter.env (OPENROUTER_API_KEY=...).

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
// App attribution on openrouter.ai; one fixed URL so dev and prod count as one app.
const APP_HEADERS = { "HTTP-Referer": "https://collections.dabrewer.dev", "X-Title": "Collections" };

let cachedKey: string | null = null;
export function openRouterKey(): string {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY.trim();
  if (cachedKey !== null) return cachedKey;
  cachedKey = "";
  try {
    const txt = readFileSync(join(homedir(), ".config", "jarvis", "openrouter.env"), "utf8");
    cachedKey = txt.match(/^\s*(?:export\s+)?OPENROUTER_API_KEY\s*=\s*['"]?([^'"\s#]+)/m)?.[1] ?? "";
  } catch {
    // no key file
  }
  return cachedKey;
}

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type Tool = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };

export class OpenRouterError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type ChatResult = { message: Extract<ChatMessage, { role: "assistant" }>; finish: string; model: string; cost: number };

export async function chat(opts: {
  model: string;
  messages: ChatMessage[];
  tools?: Tool[];
  webResults?: number; // > 0 turns on OpenRouter's web plugin for this call
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<ChatResult> {
  const key = openRouterKey();
  if (!key) throw new OpenRouterError("OpenRouter key not configured", 503);
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    max_tokens: opts.maxTokens ?? 4000,
    usage: { include: true },
    reasoning: { effort: "low" },
  };
  if (opts.tools?.length) body.tools = opts.tools;
  if (opts.webResults) body.plugins = [{ id: "web", max_results: opts.webResults }];
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...APP_HEADERS },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000),
    });
  } catch (e) {
    throw new OpenRouterError(`${opts.model}: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`, 504);
  }
  const text = await res.text();
  let data: {
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] }; finish_reason?: string }[];
    error?: { message?: string };
    model?: string;
    usage?: { cost?: number };
  } = {};
  try {
    data = JSON.parse(text);
  } catch {
    // non-JSON error page
  }
  if (!res.ok || data.error) throw new OpenRouterError(`${opts.model}: ${data.error?.message ?? text.slice(0, 200)}`, res.status >= 400 ? res.status : 502);
  const choice = data.choices?.[0];
  const msg = choice?.message ?? {};
  return {
    message: { role: "assistant", content: msg.content ?? null, ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}) },
    finish: choice?.finish_reason ?? "",
    model: data.model ?? opts.model,
    cost: Number(data.usage?.cost ?? 0),
  };
}
