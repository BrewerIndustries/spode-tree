"use client";

import { useState } from "react";

// An item photo that falls back to the area's emoji when it's missing or fails
// to load (a remote cover the server couldn't fetch answers 404).
export default function Photo({ src, alt = "", emoji, className, lazy = true }: { src: string | null; alt?: string; emoji: string; className?: string; lazy?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return (
      <span className="placeholder" aria-hidden>
        {emoji}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} loading={lazy ? "lazy" : undefined} onError={() => setFailed(src)} />
  );
}
