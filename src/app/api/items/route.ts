import { NextRequest } from "next/server";
import { areaByKey } from "@/lib/areas";
import { addCustom, getItem, listItems, setNote, setOwned, setWish } from "@/lib/db";
import { storeFromBase64, storeFromFile, storeFromUrl } from "@/lib/images";
import { bad, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  const area = areaByKey(req.nextUrl.searchParams.get("area") ?? "");
  if (!area || area.kind === "group") return bad("unknown area");
  return json({ items: listItems(area.key) });
}

// Add something the catalog is missing (or anything, in a search-only area).
// multipart/form-data so a photo can ride along; imageUrl (and its fallback
// imageThumb) are downloaded and stored locally instead of hotlinked.
// status: "own" (default) puts it straight in the collection, "wish" on the wishlist.
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return bad("expected form data");
  }
  const str = (k: string) => String(form.get(k) ?? "").trim();
  const area = areaByKey(str("area") || "spode");
  if (!area || area.kind === "group") return bad("unknown area");
  const name = str("name").slice(0, 200);
  const collection = (str("collection") || "Other").slice(0, 60);
  const type = (str("type") || (area.kind === "search" ? "Bourbon" : "Other")).slice(0, 60);
  if (!name) return bad("a name is required");

  let image: string | null = null;
  try {
    const file = form.get("image");
    if (file instanceof File && file.size > 0) image = await storeFromFile(file);
    else if (str("imageData")) image = await storeFromBase64(str("imageData"), str("imageType"));
    else if (str("imageUrl") || str("imageThumb")) image = await storeFromUrl(str("imageUrl"), str("imageThumb"));
  } catch (e) {
    // A photo that won't download shouldn't block adding the bottle.
    if (!str("imageThumb") && !str("imageUrl")) return bad((e as Error).message);
  }
  const id = addCustom({ area: area.key, name, collection, type, notes: str("notes").slice(0, 1000), image, isSet: form.get("isSet") === "on" });
  const status = str("status") || "own";
  if (status === "wish") setWish(id, true);
  else if (status === "own") setOwned(id, true, Number(str("qty")) || 1);
  if (str("note")) setNote(id, str("note"));
  return json({ item: getItem(id) }, 201);
}
