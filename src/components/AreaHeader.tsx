import Link from "next/link";
import { trail, type Area } from "@/lib/areas";

// Colored header for an area page: breadcrumb back to the hub, title, an action
// on the right, and whatever progress the page passes as children.
export default function AreaHeader({ area, right, children }: { area: Area; right?: React.ReactNode; children?: React.ReactNode }) {
  const crumbs = trail(area).slice(0, -1);
  return (
    <header className="bg-[var(--brand)] text-[var(--brand-ink)]">
      <div className="mx-auto max-w-6xl px-4 pb-4 pt-4">
        <nav className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-semibold opacity-80">
          <Link href="/" className="hover:underline">
            Collections
          </Link>
          {crumbs.map((c) => (
            <span key={c.key} className="flex items-center gap-1.5">
              <span aria-hidden>›</span>
              <Link href={c.path} className="hover:underline">
                {c.short}
              </Link>
            </span>
          ))}
          <span className="ml-auto flex gap-3">
            <Link href="/wishlist" className="hover:underline">
              ♡ Wishlist
            </Link>
          </span>
        </nav>
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] opacity-70">{area.eyebrow}</p>
            <h1 className="serif text-[26px] font-semibold leading-tight">{area.name}</h1>
          </div>
          {right && <div className="ml-auto mt-1 flex-none">{right}</div>}
        </div>
        {children}
      </div>
    </header>
  );
}
