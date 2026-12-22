"use client";

import Link from "next/link";
import { useState } from "react";
import { areaByKey, areaStyle, childrenOf, type Area } from "@/lib/areas";
import type { AreaStats } from "@/lib/db";
import AddSheet from "./AddSheet";
import AreaHeader from "./AreaHeader";

// The home page (all collections) and a group page (Bourbon): a tile per area
// with its progress, plus "Add with AI" that files things into the right area.
export default function Hub({ group, areaKeys, stats }: { group?: string; areaKeys: string[]; stats: Record<string, AreaStats> }) {
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const groupArea = group ? areaByKey(group)! : null;
  const areas = areaKeys.map((k) => areaByKey(k)!);

  const roll = (a: Area): AreaStats => {
    if (a.kind !== "group") return stats[a.key] ?? { have: 0, total: 0, wish: 0, added: 0 };
    return childrenOf(a.key).reduce((t, c) => {
      const s = stats[c.key] ?? { have: 0, total: 0, wish: 0, added: 0 };
      // a search-only area has no catalog: everything owned there is a bottle on the shelf
      return { have: t.have + s.have, total: t.total + s.total, wish: t.wish + s.wish, added: t.added + s.added };
    }, { have: 0, total: 0, wish: 0, added: 0 });
  };

  const addButton = (
    <button className="btn btn-primary" onClick={() => setAdding(true)}>
      ✨ Add with AI
    </button>
  );

  return (
    <>
      {groupArea ? (
        <AreaHeader area={groupArea} right={addButton}>
          <p className="mt-2 text-sm opacity-80">{groupArea.blurb}</p>
        </AreaHeader>
      ) : (
        <header className="hub-header text-[var(--brand-ink)]">
          <div className="mx-auto flex max-w-6xl items-start gap-3 px-4 pb-6 pt-6">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] opacity-70">Dan’s cabinet, shelf & bar</p>
              <h1 className="serif text-[30px] font-semibold leading-tight">Collections</h1>
            </div>
            <div className="ml-auto mt-1 flex flex-wrap justify-end gap-2">
              <Link className="btn" href="/wishlist">
                ♡ Wishlist
              </Link>
              {addButton}
            </div>
          </div>
        </header>
      )}

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-5">
        {added.length > 0 && (
          <p className="mb-4 rounded-lg bg-[var(--good)]/10 px-3 py-2 text-sm text-[var(--good)]">
            Added {added.join(", ")}. Refresh to see the new counts.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {areas.map((a) => {
            const s = roll(a);
            const pct = s.total ? Math.round((s.have / s.total) * 100) : 0;
            const kids = childrenOf(a.key);
            return (
              <Link key={a.key} href={a.path} className="tile" style={areaStyle(a) as React.CSSProperties} data-area>
                <div className="tile-top">
                  <span className="text-3xl" aria-hidden>
                    {a.emoji}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] opacity-70">{a.eyebrow}</p>
                    <h2 className="serif text-xl font-semibold leading-tight">{a.name}</h2>
                  </div>
                </div>
                <div className="space-y-2 p-4">
                  <p className="text-sm text-[var(--muted)]">{a.blurb}</p>
                  {a.kind === "search" || a.kind === "group" ? (
                    <p className="text-sm">
                      <b>{s.have}</b> {s.have === 1 ? a.unit[0] : a.unit[1]} on the shelf
                    </p>
                  ) : (
                    <>
                      <p className="text-sm">
                        <b>{s.have.toLocaleString()}</b> of {s.total.toLocaleString()} {a.unit[1]} · {pct}%
                      </p>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--sunk)]">
                        <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${Math.max(pct, s.have ? 1 : 0)}%` }} />
                      </div>
                    </>
                  )}
                  {s.wish > 0 && <p className="text-sm text-[var(--accent)]">♥ {s.wish} on the wishlist</p>}
                  {kids.length > 0 && <p className="text-xs text-[var(--muted)]">{kids.map((k) => k.short).join(" · ")}</p>}
                </div>
              </Link>
            );
          })}
        </div>
      </main>

      {adding && <AddSheet area={null} initialMode="ai" onClose={() => setAdding(false)} onAdded={(item) => setAdded((cur) => [...cur, item.name])} />}
    </>
  );
}
