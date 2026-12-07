import type { CSSProperties } from 'react';

/**
 * The art. Every picture on the site was generated as one set, in one
 * cel-shaded style, and is served from /public/art: the emblem, the two
 * chests, the hat, the coin and the map. (The wanted poster is a CSS
 * background, and the two scenes are loops: see Loop.tsx.)
 *
 * The wordmark is the name, hand-lettered in the same style, with the straw
 * hat on the K. It comes in two sizes: the large one for the hero, the small
 * one for the header and footer.
 *
 * The emblem is also painted for each season (lib/season.ts): the same skull
 * in that season's hat.
 *
 * Each is listed here with its real size, so an image reserves its space
 * before it loads and nothing on the page jumps.
 */
const ART = {
  emblem: [512, 411],
  'emblem-christmas': [512, 404],
  wordmark: [1400, 456],
  'wordmark-sm': [520, 169],
  'chest-open': [800, 734],
  'chest-shut': [640, 537],
  hat: [480, 330],
  coin: [256, 275],
  map: [1600, 905],
} as const;

export type ArtName = keyof typeof ART;

type Props = {
  name: ArtName;
  className?: string;
  style?: CSSProperties;
  /** Leave empty for decoration; describe the picture when it says something. */
  alt?: string;
  /** Above the fold: load at once. Everything else waits until it is near. */
  eager?: boolean;
};

export function Art({ name, className, style, alt = '', eager = false }: Props) {
  const [width, height] = ART[name];
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed for the page
    <img
      className={className}
      style={style}
      src={`/art/${name}.webp`}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
    />
  );
}

/** A four-point twinkle, the one thing still drawn in code. */
export function Spark({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" aria-hidden focusable="false">
      <path d="M12 0c1 7 4 10 12 12-8 2-11 5-12 12-1-7-4-10-12-12 8-2 11-5 12-12Z" />
    </svg>
  );
}
