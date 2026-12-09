import type { CSSProperties, ReactNode } from 'react';

import { Art } from '@/components/art';
import type { Size } from './catalog';

/**
 * The parts every overlay is built from. An overlay is drawn for a fixed box
 * of design pixels; Frame hands that box to the stylesheet, which turns one
 * design pixel into the length --u, so the whole thing scales with the browser
 * source it is shown in (see overlay.css).
 */

/** `n` design pixels, as a length that scales with the browser source. */
export const u = (n: number) => `calc(${n} * var(--u))`;

/**
 * Kick names run to 25 letters and the lettering is wide: a long name is set
 * a size or two smaller (see [data-long] in the stylesheet) before it is cut.
 * The name's face stands in front of it and is about two letters wide.
 */
export const longName = (name: string) => (name.length > 14 ? 2 : name.length > 9 ? 1 : undefined);

export function Frame({ name, size, center, children }: { name: string; size: Size; center?: boolean; children: ReactNode }) {
  return (
    <div className={`ov ov--${name}`} data-center={center || undefined} style={{ '--w': size.w, '--h': size.h } as CSSProperties}>
      {children}
    </div>
  );
}

/** The title bar: the site's mark, what this is, and a chip or two on the right. */
export function Head({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="ov-head">
      <Art name="emblem" className="ov-mark" eager />
      <b className="ov-head-title">{title}</b>
      {children}
    </header>
  );
}

export function Chip({ tone, children }: { tone?: 'live' | 'gold'; children: ReactNode }) {
  return (
    <span className="ov-chip" data-tone={tone}>
      {children}
    </span>
  );
}

/** How to join in from chat: "Type !call and a slot". */
export function SayInChat({ command, then }: { command: string; then: string }) {
  return (
    <span className="ov-chip ov-say" data-tone="gold">
      Type <b>{command}</b> {then}
    </span>
  );
}
