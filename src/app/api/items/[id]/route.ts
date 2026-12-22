import { NextRequest } from "next/server";
import { deleteCustom, getItem, itemExists, setNote, setOwned, setStoppers, setWish } from "@/lib/db";
import { removeStored } from "@/lib/images";
import { bad, body, json, notFound, type Ctx } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// { owned?: boolean, qty?: number, note?: string, wish?: boolean, stoppers?: "01001000" }
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!itemExists(id)) return notFound();
  const b = await body(req);
  if (!b) return bad("expected a JSON object");
  if (b.qty !== undefined && (typeof b.qty !== "number" || !Number.isFinite(b.qty))) return bad("qty must be a number");
  if (b.owned !== undefined) {
    if (typeof b.owned !== "boolean") return bad("owned must be true or false");
    setOwned(id, b.owned, b.qty as number | undefined);
  } else if (b.qty !== undefined) {
    setOwned(id, (b.qty as number) > 0, b.qty as number);
  }
  if (b.wish !== undefined) {
    if (typeof b.wish !== "boolean") return bad("wish must be true or false");
    setWish(id, b.wish);
  }
  if (b.stoppers !== undefined) {
    if (typeof b.stoppers !== "string" || !/^[01]{8}$/.test(b.stoppers)) return bad("stoppers must be 8 characters of 0 and 1");
    if (getItem(id)?.stoppers === undefined) return bad("only Blanton's bottles have stoppers");
    setStoppers(id, b.stoppers);
  }
  if (b.note !== undefined) {
    if (typeof b.note !== "string") return bad("note must be text");
    setNote(id, b.note);
  }
  return json({ item: getItem(id) });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const image = deleteCustom(id);
  if (image === null) return notFound(); // catalog entries can't be deleted
  if (image) await removeStored(image);
  return json({ ok: true });
}
