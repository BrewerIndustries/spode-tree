"use client";

import { useEffect, useRef, useState } from "react";
import type { Area } from "@/lib/areas";
import { AREAS } from "@/lib/areas";
import type { Item } from "@/lib/types";
import { addItem, cleanTitle, parse, patchItem, searchWeb, shrinkImage, type ImageResult } from "@/lib/client";

type Mode = "ai" | "web" | "manual";

type Props = {
  area: Area | null; // null = opened from the hub; the assistant picks the area
  collections?: string[];
  types?: string[];
  initialMode?: Mode;
  onClose: () => void;
  onAdded: (item: Item) => void;
};

export default function AddSheet({ area, collections = [], types = [], initialMode, onClose, onAdded }: Props) {
  const [mode, setMode] = useState<Mode>(initialMode ?? (area?.kind === "search" ? "web" : "ai"));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const unit = area?.unit[0] ?? "item";
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="panel panel-wide flex max-h-[90vh] flex-col overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Add a ${unit}`}>
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-5 pb-3 pt-4">
          <h2 className="serif text-xl font-semibold">Add {area ? `a ${unit}` : "something"}</h2>
          <button className="btn btn-sm ml-auto" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="px-5 pt-3">
          <div className="seg w-full" role="tablist">
            {(
              [
                ["ai", "✨ Ask AI"],
                ["web", "Search the web"],
                ...(area ? [["manual", "Type it in"]] : []),
              ] as [Mode, string][]
            ).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={mode === k} className={`flex-1 ${mode === k ? "on" : ""}`} onClick={() => setMode(k)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {mode === "ai" && <Assistant area={area} onAdded={onAdded} />}
          {mode === "web" && <WebSearch area={area ?? AREAS.find((a) => a.key === "bourbon-other")!} collections={collections} onAdded={onAdded} />}
          {mode === "manual" && area && <Manual area={area} collections={collections} types={types} onAdded={onAdded} />}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Ask AI */

type Proposal = {
  area: string;
  catalogId: string | null;
  name: string;
  collection: string;
  type: string;
  imageUrl: string | null;
  sourceUrl: string | null;
  notes: string;
  status: "own" | "wish";
  owned?: boolean;
  wish?: boolean;
  image?: string | null;
};
type Rung = { id: string; label: string };
type Ask = { history: unknown[]; text: string; image?: { data: string; type: string } };
type Turn =
  | { role: "user"; text: string; preview?: string }
  | { role: "assistant"; text: string; proposals: Proposal[]; model: string; rung: number; note?: string; ask: Ask };

function Assistant({ area, onAdded }: { area: Area | null; onAdded: (item: Item) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ data: string; type: string; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ladder, setLadder] = useState<Rung[]>([]);
  const [startRung, setStartRung] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [turns, busy]);
  useEffect(() => {
    fetch("/api/assistant")
      .then((r) => r.json())
      .then((d: { ladder?: Rung[] }) => setLadder(d.ladder ?? []))
      .catch(() => {});
  }, []);

  // Ask the server; `replace` re-asks the last question on a stronger model.
  async function ask(a: Ask, rung: number, replace: boolean) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...a, area: area?.key, rung }),
      });
      const data = await parse<{ text: string; proposals: Proposal[]; history: unknown[]; model: string; rung: number; note?: string }>(res);
      setHistory(data.history);
      const turn: Turn = { role: "assistant", text: data.text, proposals: data.proposals, model: data.model, rung: data.rung, note: data.note, ask: a };
      setTurns((t) => (replace ? [...t.slice(0, -1), turn] : [...t, turn]));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || (!text.trim() && !photo)) return;
    const msg = text.trim();
    setTurns((t) => [...t, { role: "user", text: msg || "What is this?", preview: photo?.preview }]);
    setText("");
    const img = photo;
    setPhoto(null);
    ask({ history, text: msg, image: img ? { data: img.data, type: img.type } : undefined }, startRung, false);
  }

  return (
    <div className="flex flex-col gap-3">
      {ladder.length > 1 && (
        <label className="flex items-center gap-2 self-end text-xs text-[var(--muted)]">
          Model
          <select className="field !w-auto !py-1 text-xs" value={startRung} onChange={(e) => setStartRung(Number(e.target.value))}>
            {ladder.map((r, i) => (
              <option key={r.id} value={i}>
                {r.label}
                {i === 0 ? " (default)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {turns.length === 0 && (
        <p className="text-sm text-[var(--muted)]">
          Describe it or snap a photo, e.g. <em>“Weller Full Proof I picked up last week”</em>, <em>“the gold Spode
          candy dish with the star”</em>, or a picture of a Pop! box. I’ll look it up and give you a card to add it.
        </p>
      )}
      {turns.map((t, i) =>
        t.role === "user" ? (
          <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-[var(--accent)] px-3.5 py-2 text-sm text-[var(--accent-ink)]">
            {t.preview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.preview} alt="" className="mb-1.5 max-h-40 rounded-lg" />
            )}
            {t.text}
          </div>
        ) : (
          <div key={i} className="max-w-[95%] space-y-2">
            {t.text && <div className="rounded-2xl rounded-bl-md bg-[var(--sunk)] px-3.5 py-2 text-sm">{t.text}</div>}
            {t.proposals.map((p, j) => (
              <ProposalCard key={j} p={p} onAdded={onAdded} />
            ))}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              <span>{t.note ?? t.model}</span>
              {i === turns.length - 1 && t.rung < ladder.length - 1 && (
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => ask(t.ask, t.rung + 1, true)}>
                  Ask {ladder[t.rung + 1].label} instead
                </button>
              )}
            </div>
          </div>
        ),
      )}
      {busy && <div className="w-fit rounded-2xl bg-[var(--sunk)] px-3.5 py-2 text-sm text-[var(--muted)]">Looking it up… this can take 20–40 seconds.</div>}
      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      <div ref={endRef} />
      <form className="sticky bottom-0 flex items-end gap-2 bg-[var(--card)] pt-1" onSubmit={send}>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              setPhoto(await shrinkImage(f));
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        />
        <button type="button" className="btn !px-3" onClick={() => fileRef.current?.click()} aria-label="Attach a photo" title="Attach a photo">
          📷
        </button>
        <div className="flex-1">
          {photo && (
            <div className="mb-1.5 flex items-center gap-2 text-xs text-[var(--muted)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.preview} alt="" className="h-10 w-10 rounded object-cover" />
              Photo attached
              <button type="button" className="btn btn-sm" onClick={() => setPhoto(null)}>
                Remove
              </button>
            </div>
          )}
          <textarea
            className="field min-h-[44px] resize-none"
            rows={1}
            placeholder={photo ? "Anything to add? (optional)" : "What are you adding?"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
        </div>
        <button className="btn btn-primary" disabled={busy || (!text.trim() && !photo)}>
          Send
        </button>
      </form>
    </div>
  );
}

function ProposalCard({ p, onAdded }: { p: Proposal; onAdded: (item: Item) => void }) {
  const [done, setDone] = useState<"own" | "wish" | null>(p.owned ? "own" : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const target = AREAS.find((a) => a.key === p.area);

  async function act(status: "own" | "wish") {
    setBusy(true);
    setError("");
    try {
      const item = p.catalogId
        ? await patchItem(p.catalogId, status === "own" ? { owned: true } : { wish: true })
        : await addItem({ area: p.area, name: p.name, collection: p.collection, type: p.type, notes: p.notes, imageUrl: p.imageUrl, status });
      setDone(status);
      onAdded(item);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const img = p.image ?? p.imageUrl;
  return (
    <div className="flex gap-3 rounded-xl border border-[var(--line)] p-2.5">
      <span className="photo !aspect-square h-20 w-20 flex-none overflow-hidden rounded-lg">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="placeholder !text-2xl">{target?.emoji ?? "📦"}</span>
        )}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold leading-snug">{p.name}</p>
        <p className="text-xs text-[var(--muted)]">
          {target?.short} · {p.collection} · {p.type}
          {p.catalogId && " · in the catalog"}
        </p>
        {p.notes && <p className="mt-0.5 line-clamp-2 text-xs">{p.notes}</p>}
        {p.sourceUrl && (
          <a className="text-xs underline" href={p.sourceUrl} target="_blank" rel="noreferrer">
            source
          </a>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {done ? (
            <span className="text-sm font-semibold text-[var(--good)]">✓ {done === "own" ? "In your collection" : "On your wishlist"}</span>
          ) : (
            <>
              <button className={`btn btn-sm ${p.status === "own" ? "btn-primary" : ""}`} disabled={busy} onClick={() => act("own")}>
                I have it
              </button>
              <button className={`btn btn-sm ${p.status === "wish" ? "btn-primary" : ""}`} disabled={busy || p.wish} onClick={() => act("wish")}>
                {p.wish ? "♥ Already wished" : "♡ Wishlist"}
              </button>
            </>
          )}
        </div>
        {error && <p className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- Search the web */

function WebSearch({ area, collections, onAdded }: { area: Area; collections: string[]; onAdded: (item: Item) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ImageResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pick, setPick] = useState<ImageResult | null>(null);

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setError("");
    setPick(null);
    try {
      setResults(await searchWeb(`${q} ${area.searchHint}`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (pick) {
    return (
      <Confirm
        area={area}
        collections={collections}
        initial={{ name: cleanTitle(pick.title) || q, imageUrl: pick.image, imageThumb: pick.thumb, preview: pick.thumb, source: pick.page }}
        onBack={() => setPick(null)}
        onAdded={onAdded}
      />
    );
  }

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={run}>
        <input
          className="field"
          type="search"
          autoFocus
          placeholder={area.key === "funko" ? "e.g. Darth Vader 01 Pop" : area.parent === "bourbon" ? "e.g. Old Forester 1920" : "Search…"}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="btn btn-primary" disabled={busy || !q.trim()}>
          {busy ? "…" : "Search"}
        </button>
      </form>
      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      {results && results.length === 0 && <p className="text-sm text-[var(--muted)]">Nothing found. Try fewer words, or Ask AI.</p>}
      {results && results.length > 0 && (
        <>
          <p className="text-xs text-[var(--muted)]">Tap the right one.</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {results.map((r, i) => (
              <button key={i} className="piece !rounded-lg" onClick={() => setPick(r)} title={r.title}>
                <span className="photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </span>
                <span className="line-clamp-2 px-1.5 py-1 text-[11px] leading-tight">{r.title}</span>
                <span className="truncate px-1.5 pb-1 text-[10px] text-[var(--muted)]">{r.source}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type Draft = { name: string; imageUrl: string; imageThumb: string; preview: string; source: string };

function Confirm({ area, collections, initial, onBack, onAdded }: { area: Area; collections: string[]; initial: Draft; onBack: () => void; onAdded: (item: Item) => void }) {
  const [busy, setBusy] = useState<"own" | "wish" | null>(null);
  const [error, setError] = useState("");
  const [added, setAdded] = useState<Item | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function save(status: "own" | "wish") {
    const f = new FormData(formRef.current!);
    if (!String(f.get("name") ?? "").trim()) return setError("Give it a name");
    setBusy(status);
    setError("");
    try {
      const item = await addItem({
        area: area.key,
        name: String(f.get("name")),
        collection: String(f.get("collection")),
        type: String(f.get("type")),
        note: String(f.get("note")),
        notes: initial.source ? `Found on ${new URL(initial.source).hostname.replace(/^www\./, "")}` : "",
        imageUrl: initial.imageUrl,
        imageThumb: initial.imageThumb,
        status,
      });
      setAdded(item);
      onAdded(item);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (added) {
    return (
      <div className="space-y-3 text-center">
        <p className="font-semibold text-[var(--good)]">✓ Added {added.name}{added.wish ? " to your wishlist" : ""}</p>
        <button className="btn" onClick={onBack}>
          Add another
        </button>
      </div>
    );
  }

  return (
    <form ref={formRef} className="space-y-3" onSubmit={(e) => e.preventDefault()}>
      <div className="flex gap-3">
        <span className="photo !aspect-square h-28 w-28 flex-none overflow-hidden rounded-lg">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={initial.preview} alt="" referrerPolicy="no-referrer" />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <input className="field" name="name" defaultValue={initial.name} placeholder="Name" required />
          <input className="field" name="collection" list="confirm-collections" placeholder={area.groupLabel} />
          <datalist id="confirm-collections">
            {collections.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
      </div>
      <input className="field" name="type" placeholder={`${area.typeLabel} (e.g. ${area.parent === "bourbon" ? "Straight Bourbon, Rye, Single Barrel" : "Standard"})`} />
      <input className="field" name="note" placeholder="My notes (where bought, price, opened…)" />
      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn mr-auto" onClick={onBack}>
          ← Back to results
        </button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => save("wish")}>
          {busy === "wish" ? "Adding…" : "♡ Wishlist"}
        </button>
        <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => save("own")}>
          {busy === "own" ? "Adding…" : "I have it"}
        </button>
      </div>
    </form>
  );
}

/* ----------------------------------------------------------- Type it in */

function Manual({ area, collections, types, onAdded }: { area: Area; collections: string[]; types: string[]; onAdded: (item: Item) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const form = new FormData(e.currentTarget);
      form.set("area", area.key);
      const status = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ?? "own";
      form.set("status", status);
      const item = (await parse<{ item: Item }>(await fetch("/api/items", { method: "POST", body: form }))).item;
      onAdded(item);
      e.currentTarget?.reset();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <p className="text-sm text-[var(--muted)]">For anything the catalog is missing.</p>
      <input className="field" name="name" placeholder={`Name`} required />
      <div className="grid grid-cols-2 gap-2">
        <input className="field" name="collection" list="add-collections" placeholder={area.groupLabel} required />
        <input className="field" name="type" list="add-types" placeholder={area.typeLabel} required />
      </div>
      <datalist id="add-collections">
        {collections.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="add-types">
        {types.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <label className="block text-sm">
        <span className="mb-1 block font-semibold">Photo</span>
        <input className="field" type="file" name="image" accept="image/jpeg,image/png,image/webp,image/gif" />
      </label>
      <input className="field" name="imageUrl" type="url" placeholder="…or paste an image URL" />
      <input className="field" name="notes" placeholder="Details (optional)" />
      {area.key === "spode" && (
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="isSet" className="h-4 w-4 accent-[var(--good)]" />
          This is a set (place setting, boxed set…): pick its pieces after adding
        </label>
      )}
      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        {area.kind === "catalog" && (
          <button className="btn mr-auto" name="status" value="none" disabled={busy} title="Add it to the list without ticking it">
            Just add to list
          </button>
        )}
        <button className="btn" name="status" value="wish" disabled={busy}>
          ♡ Wishlist
        </button>
        <button className="btn btn-primary" name="status" value="own" disabled={busy}>
          {busy ? "Adding…" : "I have it"}
        </button>
      </div>
    </form>
  );
}
