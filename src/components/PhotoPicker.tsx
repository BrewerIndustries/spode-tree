"use client";

import { useState } from "react";
import type { Item } from "@/lib/types";
import { searchWeb, setPhoto, type ImageResult } from "@/lib/client";

// Swap an item's photo: pick from an image search, or upload one.
export default function PhotoPicker({ item, hint, onDone, onCancel }: { item: Item; hint: string; onDone: (item: Item) => void; onCancel: () => void }) {
  const [q, setQ] = useState(`${item.name} ${hint}`.trim());
  const [results, setResults] = useState<ImageResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResults(await searchWeb(q));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function choose(fields: Record<string, string | Blob>) {
    setBusy(true);
    setError("");
    try {
      onDone(await setPhoto(item.id, fields));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-[var(--line)] p-3">
      <h3 className="font-semibold">Change photo</h3>
      <form className="flex gap-2" onSubmit={run}>
        <input className="field !py-[7px]" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-sm" disabled={busy}>
          Search
        </button>
      </form>
      {results && (
        <div className="grid max-h-72 grid-cols-4 gap-1.5 overflow-y-auto">
          {results.map((r, i) => (
            <button key={i} className="photo overflow-hidden rounded-md border border-[var(--line)] !p-0" disabled={busy} onClick={() => choose({ imageUrl: r.image, imageThumb: r.thumb })} title={r.title}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="!p-1" />
            </button>
          ))}
        </div>
      )}
      <label className="btn btn-sm cursor-pointer">
        Upload a photo
        <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && choose({ image: e.target.files[0] })} />
      </label>
      {busy && <p className="text-xs text-[var(--muted)]">Working…</p>}
      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      <div className="flex justify-end">
        <button className="btn btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
