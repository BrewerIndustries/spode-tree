"use client";

import Link from "next/link";
import { useState } from "react";
import { AREAS, areaByKey, areaStyle } from "@/lib/areas";
import type { Item } from "@/lib/types";
import { patchItem } from "@/lib/client";
import Photo from "./Photo";

// Everything wished for, across collections, grouped by area.
export default function Wishlist({ initial }: { initial: Item[] }) {
  const [items, setItems] = useState(initial);
  const [error, setError] = useState("");

  async function act(id: string, change: { owned?: boolean; wish?: boolean }) {
    setError("");
    try {
      await patchItem(id, change);
      setItems((cur) => cur.filter((i) => i.id !== id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const groups = AREAS.filter((a) => a.kind !== "group")
    .map((a) => ({ area: a, items: items.filter((i) => i.area === a.key).sort((x, y) => x.name.localeCompare(y.name)) }))
    .filter((g) => g.items.length);

  return (
    <>
      <header className="hub-header text-[var(--brand-ink)]">
        <div className="mx-auto max-w-6xl px-4 pb-5 pt-4">
          <nav className="mb-2 text-[12px] font-semibold opacity-80">
            <Link href="/" className="hover:underline">
              Collections
            </Link>
          </nav>
          <h1 className="serif text-[28px] font-semibold leading-tight">♡ Wishlist</h1>
          <p className="mt-1 text-sm opacity-80">
            {items.length} {items.length === 1 ? "thing" : "things"} to hunt for. Tick one when you find it and it moves into the collection.
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-8 px-4 pb-24 pt-5">
        {error && <p className="rounded-lg bg-[var(--danger)]/10 px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
        {groups.length === 0 && (
          <p className="py-16 text-center text-[var(--muted)]">Nothing on the wishlist. Tap ♡ on anything in a collection, or add one with AI.</p>
        )}
        {groups.map(({ area, items }) => (
          <section key={area.key} style={areaStyle(area) as React.CSSProperties} data-area>
            <h2 className="mb-3 flex items-baseline gap-2">
              <Link href={area.path} className="serif text-xl font-semibold hover:underline">
                {area.parent ? `${areaByKey(area.parent)!.short} › ` : ""}
                {area.short}
              </Link>
              <span className="text-sm text-[var(--muted)]">{items.length}</span>
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-2">
                  <span className="photo !aspect-square h-16 w-16 flex-none overflow-hidden rounded-lg">
                    <Photo src={i.image} emoji={area.emoji} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-snug">{i.name}</span>
                    <span className="block truncate text-xs text-[var(--muted)]">
                      {i.collection} · {i.type}
                    </span>
                    {i.note && <span className="block truncate text-xs">{i.note}</span>}
                  </span>
                  <span className="flex flex-none flex-col gap-1">
                    <button className="btn btn-sm" onClick={() => act(i.id, { owned: true })}>
                      ✓ Got it
                    </button>
                    <button className="btn btn-sm text-[var(--muted)]" onClick={() => act(i.id, { wish: false })}>
                      Remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </>
  );
}
