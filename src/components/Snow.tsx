'use client';

import { useEffect, useRef } from 'react';

type Flake = {
  /** Where it is in the band, as fractions of the band's width and height. */
  u: number;
  v: number;
  /** How near it is, 0 far to 1 close: near flakes are larger and faster. */
  z: number;
  /** How much of the light it catches, so no two flakes are quite as white. */
  glint: number;
  /** Its own sway. */
  phase: number;
  rate: number;
};

/** A white speck with no edge: brightest at the heart, gone by the rim. */
function speck(heart: number): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 32;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  const fade = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, 'rgb(255 255 255 / 1)');
  fade.addColorStop(heart, 'rgb(255 255 255 / 0.85)');
  fade.addColorStop(heart + 0.35, 'rgb(255 255 255 / 0.25)');
  fade.addColorStop(1, 'rgb(255 255 255 / 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 32, 32);
  return sprite;
}

const flake = (): Flake => ({
  u: Math.random(),
  v: Math.random(),
  // The power keeps most of the fall far off and small, as real snow looks.
  z: Math.random() ** 1.6,
  glint: 0.75 + Math.random() * 0.25,
  phase: Math.random() * Math.PI * 2,
  rate: 0.6 + Math.random() * 0.9,
});

/**
 * Snow falling over the hero, drawn flake by flake on a canvas.
 *
 * It is meant to look like snow seen through a lens and to stay quiet: soft
 * specks with no outline, most of them small and far away, a few close to the
 * glass that pass large, blurred and faint. Each has its own speed and sway,
 * and the wind leans them the way the pennant blows, rising and falling in
 * slow gusts. Nothing moves for someone who has asked for less motion: the
 * flakes hang where they are, like the film's still. The drawing stops while
 * the hero is scrolled out of sight.
 */
export function Snow() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sharp = speck(0.4);
    const blurred = speck(0.12);
    const flakes: Flake[] = [];
    let w = 0;
    let h = 0;
    let dpr = 1;
    let scale = 1;

    const draw = (t: number, dt: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const gust = 1 + 0.45 * Math.sin(t * 0.21);
      const edge = 24 * scale;
      for (const f of flakes) {
        f.v += ((24 + f.z * 70) * scale * dt) / h;
        f.u -= ((6 + f.z * 24) * scale * gust * dt) / w;
        if (f.v > 1 + edge / h) {
          f.v = -edge / h;
          f.u = Math.random();
        }
        if (f.u < -edge / w) f.u += 1 + (2 * edge) / w;

        const x = f.u * w + Math.sin(t * f.rate + f.phase) * (4 + f.z * 14) * scale;
        const y = f.v * h;
        // The nearest are out of focus: wide, soft and faint.
        const near = f.z > 0.8;
        const size = (near ? 6 + f.z * 18 : 4.5 + f.z * 10) * scale;
        ctx.globalAlpha = (near ? 0.36 : 0.62 + f.z * 0.2) * f.glint;
        ctx.drawImage(near ? blurred : sharp, x - size / 2, y - size / 2, size, size);
      }
    };

    const fit = () => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return;
      w = box.width;
      h = box.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      // Flakes shrink a little on a phone and grow a little on a wide screen, and
      // their number follows, so the fall is as thick at every size.
      scale = Math.min(Math.max(w / 1440, 0.7), 1.25);
      const want = Math.min(Math.max(Math.round((w * h) / (2400 * scale * scale)), 60), 460);
      while (flakes.length < want) flakes.push(flake());
      flakes.length = want;
      if (still) draw(0, 0);
    };

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      // A tab that was away comes back with one long gap: the flakes do not jump.
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      draw(now / 1000, dt);
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (still || frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const sized = new ResizeObserver(fit);
    sized.observe(el);
    const seen = new IntersectionObserver(([entry]) => (entry?.isIntersecting ? start() : stop()));
    seen.observe(el);
    fit();

    return () => {
      stop();
      sized.disconnect();
      seen.disconnect();
    };
  }, []);

  return <canvas ref={canvas} className="hero-snow" aria-hidden />;
}
