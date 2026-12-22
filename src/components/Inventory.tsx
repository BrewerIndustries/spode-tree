"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { areaByKey } from "@/lib/areas";
import { collectionColor, derive, sortCollections, type Component, type Derived, type Item } from "@/lib/types";
import { patchItem } from "@/lib/client";
import ItemSheet from "./ItemSheet";
import AddSheet from "./AddSheet";
import AreaHeader from "./AreaHeader";
import Photo from "./Photo";

type Own = "all" | "have" | "need" | "wish";
type Prefs = { own: Own; collections: string[]; type: string; sort?: Sort };

type Sort = "default" | "name" | "number" | "newest" | "oldest";
const SORT_LABEL: Record<Sort, string> = { default: "Series", name: "Name", number: "Number", newest: "Newest first", oldest: "Oldest first" };
// Offer number / year sorts only where the catalog has them (Funko).
function sortOptions(items: Item[]): Sort[] {
  const out: Sort[] = ["default", "name"];
  if (items.some((i) => i.sku && /\d/.test(i.sku))) out.push("number");
  if (items.some((i) => i.year)) out.push("newest", "oldest");
  return out;
}

const PAGE = 120; // cards rendered per scroll step — Funko is ~10,000

function loadPrefs(key: string): Prefs | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Prefs) : null;
  } catch {
    return null;
  }
}

export default function Inventory({ areaKey, initial }: { areaKey: string; initial: Item[] }) {
  const area = areaByKey(areaKey)!;
  const searchOnly = area.kind === "search";
  const prefsKey = areaKey === "spode" ? "spode-tree:filters" : `collections:${areaKey}:filters`;
  const [items, setItems] = useState(initial);
  const derived = useMemo(() => derive(items), [items]);
  // Lower-cased text per item, built once rather than on every keystroke.
  const hay = useMemo(() => new Map(derived.map((i) => [i.id, `${i.name} ${i.collection} ${i.type} ${i.sku ?? ""} ${i.note} ${i.notes}`.toLowerCase()])), [derived]);

  const [own, setOwn] = useState<Own>("all");
  const [collections, setCollections] = useState<string[]>([]);
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("default");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [shown, setShown] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const p = loadPrefs(prefsKey);
    if (!p) return;
    setOwn(p.own ?? "all");
    setCollections(p.collections ?? []);
    setType(p.type ?? "");
    setSort(p.sort ?? "default");
  }, [prefsKey]);
  useEffect(() => {
    try {
      localStorage.setItem(prefsKey, JSON.stringify({ own, collections, type, sort }));
    } catch {}
  }, [prefsKey, own, collections, type, sort]);

  const filterKey = `${own}|${collections.join(",")}|${type}|${q}|${sort}`;
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setShown(PAGE);
  }
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setShown((n) => n + PAGE), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);

  const allCollections = useMemo(() => sortCollections([...new Set(items.map((i) => i.collection))]), [items]);
  const allTypes = useMemo(() => [...new Set(items.map((i) => i.type))].sort(), [items]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchQ = (i: Derived) => !words.length || words.every((w) => hay.get(i.id)!.includes(w));
  const matchOwn = (i: Derived) => own === "all" || (own === "have" ? i.have : own === "need" ? !i.have : i.wish && !i.owned);
  const matchCol = (i: Derived) => collections.length === 0 || collections.includes(i.collection);
  const matchType = (i: Derived) => !type || i.type === type;

  // Counts for every chip in one pass; each respects the *other* filters so a
  // chip's number matches what tapping it would show.
  const counts = useMemo(() => {
    const own = { all: 0, have: 0, need: 0, wish: 0 };
    const col = new Map<string, [number, number]>();
    const typ = new Map<string, number>();
    for (const i of derived) {
      const c = matchCol(i), t = matchType(i), o = matchOwn(i);
      if (c && t) {
        own.all++;
        if (i.have) own.have++;
        else own.need++;
        if (i.wish && !i.owned) own.wish++;
      }
      if (t) {
        const cur = col.get(i.collection) ?? [0, 0];
        col.set(i.collection, [cur[0] + (i.have ? 1 : 0), cur[1] + 1]);
      }
      if (c && o) typ.set(i.type, (typ.get(i.type) ?? 0) + 1);
    }
    return { own, col, typ };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [derived, own, collections, type]);

  const colRank = new Map(allCollections.map((c, n) => [c, n]));
  const sorts = useMemo(() => sortOptions(items), [items]);
  const byDefault = (a: Derived, b: Derived) =>
    colRank.get(a.collection)! - colRank.get(b.collection)! || a.type.localeCompare(b.type) || a.name.localeCompare(b.name);
  const byName = (a: Derived, b: Derived) => a.name.localeCompare(b.name) || byDefault(a, b);
  const num = (i: Derived) => (i.sku ? parseInt(i.sku.replace(/\D/g, ""), 10) : NaN);
  const last = (x: number) => (Number.isNaN(x) ? Infinity : x); // unknowns sort to the end
  const compare: Record<Sort, (a: Derived, b: Derived) => number> = {
    default: byDefault,
    name: byName,
    number: (a, b) => last(num(a)) - last(num(b)) || byName(a, b),
    newest: (a, b) => last(-(a.year ?? NaN)) - last(-(b.year ?? NaN)) || byName(a, b),
    oldest: (a, b) => last(a.year ?? NaN) - last(b.year ?? NaN) || byName(a, b),
  };
  const visible = derived.filter((i) => matchQ(i) && matchOwn(i) && matchCol(i) && matchType(i)).sort(compare[sorts.includes(sort) ? sort : "default"]);
  // Progress counts single items; a set counts through the pieces it contains.
  const pieces = derived.filter((i) => !i.isSet);
  const haveCount = pieces.filter((i) => i.have).length;
  const sets = derived.filter((i) => i.isSet);
  const wishCount = derived.filter((i) => i.wish && !i.owned).length;

  function applyLocal(id: string, change: Partial<Pick<Item, "owned" | "qty" | "note" | "wish" | "stoppers">>) {
    setItems((cur) =>
      cur.map((i) => {
        if (i.id !== id) return i;
        const next = { ...i, ...change };
        if (change.owned === true && !i.owned) next.qty = Math.max(1, change.qty ?? 1);
        if (change.owned === false) next.qty = 0;
        if (change.qty !== undefined && change.owned === undefined) next.owned = change.qty > 0;
        if (next.owned && change.wish === undefined) next.wish = false;
        return next;
      }),
    );
  }

  async function patch(id: string, change: Partial<Pick<Item, "owned" | "qty" | "note" | "wish" | "stoppers">>) {
    const before = items;
    applyLocal(id, change);
    setError("");
    try {
      const item = await patchItem(id, change);
      setItems((cur) => cur.map((i) => (i.id === id ? item : i)));
    } catch (e) {
      setItems(before);
      setError(`Couldn't save — ${(e as Error).message}`);
    }
  }

  function upsert(item: Item) {
    if (item.area !== areaKey) {
      setNotice(`Added “${item.name}” to ${areaByKey(item.area)?.name ?? item.area}.`);
      return;
    }
    setItems((cur) => (cur.some((i) => i.id === item.id) ? cur.map((i) => (i.id === item.id ? item : i)) : [...cur, item]));
  }

  async function saveComponents(id: string, components: Component[]) {
    setError("");
    const res = await fetch(`/api/items/${encodeURIComponent(id)}/components`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ components }),
    });
    if (!res.ok) {
      setError("Couldn't save the set's pieces");
      return;
    }
    const { item } = (await res.json()) as { item: Item };
    upsert(item);
  }

  async function remove(id: string) {
    const res = await fetch(`/api/items/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      setError("Couldn't delete that");
      return;
    }
    setItems((cur) => cur.filter((i) => i.id !== id));
    setOpenId(null);
  }

  const toggleCollection = (c: string) =>
    setCollections((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const filtered = own !== "all" || collections.length > 0 || type !== "" || q.trim() !== "";
  const open = derived.find((i) => i.id === openId) ?? null;
  const [one, many] = area.unit;

  const ownTabs: [Own, string][] = searchOnly
    ? [
        ["all", `All ${counts.own.all}`],
        ["have", `Have ${counts.own.have}`],
        ["wish", `♡ Wishlist ${counts.own.wish}`],
      ]
    : [
        ["all", `All ${counts.own.all}`],
        ["have", `Have ${counts.own.have}`],
        ["need", `Need ${counts.own.need}`],
        ["wish", `♡ ${counts.own.wish}`],
      ];

  return (
    <>
      <AreaHeader
        area={area}
        right={
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            + Add {one}
          </button>
        }
      >
        {searchOnly ? (
          <p className="mt-3 text-sm opacity-85">
            <span className="serif text-2xl font-semibold">{haveCount}</span> {haveCount === 1 ? one : many} on the shelf
            {wishCount > 0 && ` · ${wishCount} on the wishlist`}
          </p>
        ) : (
          <Progress have={haveCount} total={pieces.length} unit={many} extra={sets.length > 0 ? `${sets.filter((s) => s.owned).length} of ${sets.length} sets` : wishCount > 0 ? `${wishCount} wished for` : ""} />
        )}
      </AreaHeader>

      <div className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--bg)]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl space-y-2.5 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg" role="group" aria-label="Ownership">
              {ownTabs.map(([k, label]) => (
                <button key={k} className={own === k ? "on" : ""} onClick={() => setOwn(k)} aria-pressed={own === k} title={k === "wish" ? "Wishlist" : undefined}>
                  {label}
                </button>
              ))}
            </div>
            {allTypes.length > 1 && (
              <select className="field !w-auto min-w-0 flex-1 !py-[7px] sm:flex-none" value={type} onChange={(e) => setType(e.target.value)} aria-label={area.typeLabel}>
                <option value="">All {area.typeLabel.toLowerCase()}s</option>
                {allTypes.map((t) => (
                  <option key={t} value={t}>
                    {t} ({counts.typ.get(t) ?? 0})
                  </option>
                ))}
              </select>
            )}
            {sorts.length > 2 && (
              <select className="field !w-auto min-w-0 !py-[7px]" value={sorts.includes(sort) ? sort : "default"} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by">
                {sorts.map((k) => (
                  <option key={k} value={k}>
                    Sort: {SORT_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
            <input
              className="field !py-[7px] sm:ml-auto sm:max-w-[240px]"
              type="search"
              placeholder={`Search ${many}…`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {allCollections.length > 1 && (
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
              {allCollections.map((c) => {
                const on = collections.includes(c);
                const [h, n] = counts.col.get(c) ?? [0, 0];
                return (
                  <button key={c} className={`chip ${on ? "on" : ""}`} style={on ? { background: collectionColor(c) } : undefined} onClick={() => toggleCollection(c)} aria-pressed={on}>
                    {!on && <span className="h-2.5 w-2.5 rounded-full" style={{ background: collectionColor(c) }} />}
                    {c}
                    <span className="count">{searchOnly ? n : `${h}/${n}`}</span>
                  </button>
                );
              })}
              {filtered && (
                <button
                  className="chip !border-transparent !bg-transparent text-[var(--muted)]"
                  onClick={() => {
                    setOwn("all");
                    setCollections([]);
                    setType("");
                    setQ("");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-4">
        {error && <p className="mb-3 rounded-lg bg-[var(--danger)]/10 px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
        {notice && (
          <p className="mb-3 rounded-lg bg-[var(--good)]/10 px-3 py-2 text-sm text-[var(--good)]">
            {notice}{" "}
            <button className="underline" onClick={() => setNotice("")}>
              OK
            </button>
          </p>
        )}
        {visible.length === 0 ? (
          <div className="py-16 text-center text-[var(--muted)]">
            {items.length === 0 ? (
              <>
                <p className="mb-3">Nothing here yet.</p>
                <button className="btn btn-primary" onClick={() => setAdding(true)}>
                  + Add your first {one}
                </button>
              </>
            ) : (
              <p>{own === "wish" ? "Nothing on the wishlist here yet. Tap ♡ on anything you're hunting for." : `No ${many} match these filters.`}</p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {visible.slice(0, shown).map((i) => (
              <Card
                key={i.id}
                item={i}
                emoji={area.emoji}
                onToggle={() => patch(i.id, { owned: !i.owned })}
                onWish={() => patch(i.id, { wish: !i.wish })}
                onOpen={() => setOpenId(i.id)}
              />
            ))}
          </div>
        )}
        <div ref={sentinel} aria-hidden className="h-px" />
        {shown < visible.length && (
          <p className="py-6 text-center text-sm text-[var(--muted)]">
            Showing {shown} of {visible.length.toLocaleString()} — scroll for more
          </p>
        )}
      </main>

      {open && (
        <ItemSheet
          key={open.id}
          item={open}
          area={area}
          all={derived}
          onOpen={setOpenId}
          onSaveComponents={(c) => saveComponents(open.id, c)}
          onClose={() => setOpenId(null)}
          onPatch={(c) => patch(open.id, c)}
          onReplace={upsert}
          onDelete={open.custom ? () => remove(open.id) : undefined}
        />
      )}
      {adding && (
        <AddSheet
          area={area}
          collections={allCollections}
          types={allTypes}
          onClose={() => setAdding(false)}
          onAdded={(item) => {
            upsert(item);
            if (item.isSet && item.area === areaKey) {
              setAdding(false);
              setOpenId(item.id);
            }
          }}
        />
      )}
    </>
  );
}

export function Progress({ have, total, unit, extra }: { have: number; total: number; unit: string; extra?: string }) {
  const pct = total ? Math.round((have / total) * 100) : 0;
  return (
    <>
      <div className="mt-4 flex items-baseline gap-2 text-sm">
        <span className="serif text-2xl font-semibold">{have.toLocaleString()}</span>
        <span className="opacity-80">
          of {total.toLocaleString()} {unit}
          {extra && ` · ${extra}`}
        </span>
        <span className="ml-auto font-semibold">{pct}%</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
        <div className="bar-fill h-full rounded-full bg-[#e3b341]" style={{ width: `${Math.max(pct, have > 0 ? 1 : 0)}%` }} />
      </div>
    </>
  );
}

function Card({ item, emoji, onToggle, onWish, onOpen }: { item: Derived; emoji: string; onToggle: () => void; onWish: () => void; onOpen: () => void }) {
  const viaOnly = !item.owned && item.viaQty > 0;
  return (
    <div className={`piece ${item.have ? "have" : ""}`}>
      <div className="photo">
        <button className="absolute inset-0 h-full w-full border-none bg-transparent p-0" onClick={onOpen} aria-label={`Details for ${item.name}`}>
          <Photo src={item.image} emoji={emoji} />
        </button>
        {item.isSet && (
          <span className="absolute left-2 top-2 rounded-full bg-[var(--brand)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--brand-ink)]">
            Set{item.components.length > 0 && ` · ${item.components.reduce((n, c) => n + c.qty, 0)}`}
          </span>
        )}
        <button
          className={`check ${item.owned ? "on" : viaOnly ? "via" : ""}`}
          onClick={onToggle}
          role="checkbox"
          aria-checked={item.owned ? true : viaOnly ? "mixed" : false}
          title={viaOnly ? "You have this through a set — tap to also mark a loose one" : undefined}
          aria-label={`${item.owned ? "Remove" : "Add"} ${item.name} ${item.owned ? "from" : "to"} my collection`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </button>
        {!item.owned && (
          <button className={`heart ${item.wish ? "on" : ""}`} onClick={onWish} aria-pressed={item.wish} aria-label={`${item.wish ? "Remove" : "Add"} ${item.name} ${item.wish ? "from" : "to"} wishlist`}>
            {item.wish ? "♥" : "♡"}
          </button>
        )}
        {(item.total > 1 || viaOnly) && (
          <span className="absolute bottom-2 right-2 rounded-full bg-[var(--good)] px-2 py-0.5 text-xs font-bold text-white">
            {viaOnly ? `in set${item.total > 1 ? ` ×${item.total}` : ""}` : `×${item.total}`}
          </span>
        )}
      </div>
      <button className="flex flex-1 flex-col gap-1 border-none bg-transparent p-2.5 text-left" onClick={onOpen}>
        <span className="line-clamp-2 text-[13.5px] font-semibold leading-snug">{item.name}</span>
        {item.stoppers?.includes("1") && (
          <span className="font-mono text-[12px] font-bold tracking-[0.18em] text-[var(--good)]" title="Blanton's stoppers you have">
            {[..."BLANTONS"].map((l, i) => (item.stoppers![i] === "1" ? l : "·")).join("")}
          </span>
        )}
        <span className="mt-auto flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
          <span className="h-2 w-2 flex-none rounded-full" style={{ background: collectionColor(item.collection) }} />
          <span className="truncate">
            {item.collection} · {item.sku?.startsWith("#") ? `${item.sku}${item.year ? ` · ${item.year}` : ""}` : item.type}
          </span>
        </span>
      </button>
    </div>
  );
}
