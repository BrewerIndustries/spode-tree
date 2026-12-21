import { NextRequest } from "next/server";
import { getItem, itemExists, setImage } from "@/lib/db";
import { removeStored, storeFromFile, storeFromUrl } from "@/lib/images";
import { bad, json, notFound, type Ctx } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Replace an item's photo: form data with a file, or imageUrl (+ imageThumb fallback).
export async function POST(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!itemExists(id)) return notFound();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return bad("expected form data");
  }
  let image: string;
  try {
    const file = form.get("image");
    if (file instanceof File && file.size > 0) image = await storeFromFile(file);
    else image = await storeFromUrl(String(form.get("imageUrl") ?? ""), String(form.get("imageThumb") ?? ""));
  } catch (e) {
    return bad((e as Error).message);
  }
  const old = setImage(id, image);
  if (old) await removeStored(old);
  return json({ item: getItem(id) });
}
