import { NextRequest } from "next/server";
import { searchImages, searchProvider } from "@/lib/search";
import { bad, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/search?q=… → image results to pick from.
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  if (!q.trim()) return bad("type something to search for");
  try {
    return json({ provider: searchProvider(), results: await searchImages(q) });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}
