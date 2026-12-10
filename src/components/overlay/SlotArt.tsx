'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A slot's picture at whatever size the overlay gives it, or its first letter
 * when there is none or it will not load (the bingo board, which has the room,
 * shows the title in place of the letter). The art sits on the casinos' image
 * hosts, so it is a plain <img>, loaded at once: an overlay is always in view.
 */
export function SlotArt({ name, src, className = '' }: { name: string; src?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);

  // A picture that failed before the page woke up never fires onError: look once.
  useEffect(() => {
    const el = img.current;
    if (el && src && el.complete && el.naturalWidth === 0) setFailed(src);
  }, [src]);

  if (!src || failed === src)
    return (
      <span className={`ov-art ov-art--blank ${className}`} aria-hidden>
        {name.trim().charAt(0).toUpperCase()}
        <b>{name}</b>
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- thumbnail from a casino's image host
    <img ref={img} className={`ov-art ${className}`} src={src} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
  );
}
