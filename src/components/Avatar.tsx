'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A viewer's Kick profile picture, or the first letter of their name on a coin
 * when the site has no picture for them or the picture will not load.
 *
 * The size comes from the stylesheet: `.avatar` on its own is the 34px coin of
 * a list row, `avatar--inline` sits in a line of text at the size of the
 * lettering round it (so it works in the stream overlays too, which scale).
 * `eager` is for the overlays, which are always in view.
 */
/**
 * A name with its face in front of it, in a line of text. The word joiner
 * (U+2060, no width) keeps the face on the name's line when the line wraps.
 */
export function Who({ name, src, eager }: { name: string; src?: string | null; eager?: boolean }) {
  return (
    <>
      <span className="who-face">
        <Avatar name={name} src={src} className="avatar--inline" eager={eager} />
        {'⁠'}
      </span>
      {name}
    </>
  );
}

export function Avatar({ name, src, className = '', eager = false }: { name: string; src?: string | null; className?: string; eager?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);

  // A picture that failed before the page woke up never fires onError: look once.
  useEffect(() => {
    const el = img.current;
    if (eager && el && src && el.complete && el.naturalWidth === 0) setFailed(src);
  }, [src, eager]);

  if (!src || failed === src)
    return (
      <span className={`avatar avatar--letter ${className}`} aria-hidden>
        {(name.replace(/[^a-z0-9]/gi, '')[0] ?? '?').toUpperCase()}
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a Kick profile picture, on Kick's own image host
    <img
      ref={img}
      className={`avatar ${className}`}
      src={src}
      alt=""
      width={34}
      height={34}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  );
}
