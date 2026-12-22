"use client";

import type { Item } from "./types";

// Small fetch helpers shared by the client components.

async function parse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export async function patchItem(id: string, change: Partial<Pick<Item, "owned" | "qty" | "note" | "wish" | "stoppers">>): Promise<Item> {
  const res = await fetch(`/api/items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  return (await parse<{ item: Item }>(res)).item;
}

export async function addItem(fields: Record<string, string | Blob | undefined | null>): Promise<Item> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== "") form.append(k, v);
  return (await parse<{ item: Item }>(await fetch("/api/items", { method: "POST", body: form }))).item;
}

export async function setPhoto(id: string, fields: Record<string, string | Blob>): Promise<Item> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v) form.append(k, v);
  return (await parse<{ item: Item }>(await fetch(`/api/items/${encodeURIComponent(id)}/image`, { method: "POST", body: form }))).item;
}

export type ImageResult = { title: string; image: string; thumb: string; page: string; source: string };

export async function searchWeb(q: string): Promise<ImageResult[]> {
  return (await parse<{ results: ImageResult[] }>(await fetch(`/api/search?q=${encodeURIComponent(q)}`))).results;
}

export { parse };

// Shrink a photo before sending it to the assistant (phone photos are 3–8 MB).
export async function shrinkImage(file: File, max = 1400): Promise<{ data: string; type: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error("couldn't read that photo"));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const preview = c.toDataURL("image/jpeg", 0.85);
    return { data: preview.split(",")[1], type: "image/jpeg", preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Turn a search result title into a likely product name.
export function cleanTitle(t: string): string {
  return t
    .replace(/\s*[|–—-]\s*(buy|shop|order).*$/i, "")
    .replace(/\s*[|–—]\s*[^|–—]*$/, "")
    .replace(/\b\d{2,4}\s?ml\b|\b\d(\.\d+)?\s?L\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 120);
}
