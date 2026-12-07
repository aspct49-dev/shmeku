'use client';

import { useEffect, useRef } from 'react';

import type { Season } from '@/lib/season';

/** The two scenes, and each of them as painted for a season (see lib/season.ts). */
type Scene = 'hero' | 'flag';

/** The faces on the leaderboard's posters: first, second, third, and an empty seat. */
type Face = 'wanted-1' | 'wanted-2' | 'wanted-3' | 'wanted-open';

/**
 * A picture that moves: a still, with a short silent loop of the same picture
 * laid over it once it is playing.
 *
 * The still is in the page from the first byte, so it is what paints first.
 * The film is only fetched after the page is running, and not at all for
 * someone who has asked for less motion or to save data: they keep the still,
 * which is the film's own first frame.
 */
export function Loop({ name, className, priority = false }: { name: Scene | `${Scene}-${Season}` | Face; className?: string; priority?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;

    const show = () => el.classList.add('is-playing');
    el.addEventListener('playing', show, { once: true });
    el.muted = true;
    el.src = `/art/${name}.mp4`;
    el.play().catch(() => {
      // Autoplay refused: the still stays, which is fine.
    });
    return () => el.removeEventListener('playing', show);
  }, [name]);

  return (
    <div className={className ? `loop ${className}` : 'loop'} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed for the page */}
      <img src={`/art/${name}.webp`} alt="" width={1920} height={1080} fetchPriority={priority ? 'high' : 'auto'} decoding="async" draggable={false} />
      <video ref={video} loop muted playsInline preload="none" tabIndex={-1} disablePictureInPicture />
    </div>
  );
}
