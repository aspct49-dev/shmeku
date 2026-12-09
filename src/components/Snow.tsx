'use client';

import { useEffect, useRef } from 'react';

type Flake = {
  /** Where it is in the band, as fractions of the band's width and height. */
  u: number;
  v: number;
  /** How near it is, 0 far to 1 close: near flakes are larger, brighter and faster. */
  z: number;
  /** A six-armed crystal and not a soft dot. */
  crystal: boolean;
  /** Its own sway, and for a crystal its own slow turn. */
  phase: number;
  rate: number;
  turn: number;
};

/** A soft white dot: solid at the heart, fading to nothing at the rim. */
function softDot(): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 32;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  const fade = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, 'rgb(255 255 255 / 1)');
  fade.addColorStop(0.45, 'rgb(255 255 255 / 1)');
  fade.addColorStop(0.72, 'rgb(255 255 255 / 0.45)');
  fade.addColorStop(1, 'rgb(255 255 255 / 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 32, 32);
  return sprite;
}

/** A snow crystal: six arms, each with two pairs of barbs. */
function crystal(): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  ctx.translate(32, 32);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (let arm = 0; arm < 6; arm++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -27);
    for (const [at, reach] of [
      [-13, 8],
      [-20, 6],
    ] as const) {
      ctx.moveTo(0, at);
      ctx.lineTo(-reach, at - reach * 0.7);
      ctx.moveTo(0, at);
      ctx.lineTo(reach, at - reach * 0.7);
    }
    ctx.stroke();
  }
  return sprite;
}

const flake = (): Flake => {
  // The power keeps most of the flakes far off and small, as in a real fall.
  const z = Math.random() ** 1.3;
  return {
    u: Math.random(),
    v: Math.random(),
    z,
    crystal: z > 0.5 && Math.random() < 0.25,
    phase: Math.random() * Math.PI * 2,
    rate: 0.6 + Math.random() * 0.9,
    turn: (Math.random() - 0.5) * 1.4,
  };
};

/**
 * Snow falling over the hero, drawn flake by flake on a canvas.
 *
 * Every flake has its own depth, speed and sway, the wind leans them the way
 * the pennant blows and rises and falls in slow gusts, and a few of the near
 * ones are crystals that turn as they come down. Nothing moves for someone who
 * has asked for less motion: the flakes hang where they are, like the film's
 * still. The drawing stops while the hero is scrolled out of sight.
 */
export function Snow() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dot = softDot();
    const star = crystal();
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
        f.v += ((20 + f.z * 58) * scale * dt) / h;
        f.u -= ((6 + f.z * 22) * scale * gust * dt) / w;
        if (f.v > 1 + edge / h) {
          f.v = -edge / h;
          f.u = Math.random();
        }
        if (f.u < -edge / w) f.u += 1 + (2 * edge) / w;

        const x = f.u * w + Math.sin(t * f.rate + f.phase) * (5 + f.z * 14) * scale;
        const y = f.v * h;
        ctx.globalAlpha = 0.7 + f.z * 0.3;
        if (f.crystal) {
          const size = (11 + f.z * 11) * scale;
          const angle = t * f.turn + f.phase;
          const cos = Math.cos(angle) * dpr;
          const sin = Math.sin(angle) * dpr;
          ctx.setTransform(cos, sin, -sin, cos, x * dpr, y * dpr);
          ctx.drawImage(star, -size / 2, -size / 2, size, size);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else {
          const size = (5 + f.z * 12) * scale;
          ctx.drawImage(dot, x - size / 2, y - size / 2, size, size);
        }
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
      const want = Math.min(Math.max(Math.round((w * h) / (3600 * scale * scale)), 40), 320);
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
