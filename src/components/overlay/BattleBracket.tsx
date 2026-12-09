import type { CSSProperties } from 'react';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { championOf, currentMatch, formatMult, roundLabel, roundsIn } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import type { Battle, Match } from '@/lib/types';
import { u } from './frame';
import { SlotArt } from './SlotArt';

/**
 * The whole bracket, drawn for a 1920 by 1080 scene.
 *
 * It holds at most 16 players (eight matches in the first column): past that
 * a name is too small to read on a phone watching the stream. A 32 is drawn
 * from its second round, once the first is over.
 *
 * Like the site's bracket the geometry is computed: each round's cards sit
 * centred between the two that feed them, and the wires are drawn from the
 * same numbers. Everything is in design pixels and scaled by the stylesheet.
 */

type Geometry = { rowH: number; gap: number; colW: number; colGap: number };

/** By the number of matches in the first column drawn. */
const GEOMETRY: Record<number, Geometry> = {
  1: { rowH: 92, gap: 0, colW: 460, colGap: 72 },
  2: { rowH: 92, gap: 44, colW: 460, colGap: 72 },
  4: { rowH: 76, gap: 30, colW: 440, colGap: 64 },
  8: { rowH: 46, gap: 14, colW: 400, colGap: 56 },
};
const LABEL_H = 40;

/**
 * The first round to draw, or null when the bracket cannot be shown yet:
 * a 32 while its first round is still being played.
 */
export function bracketStart(matches: Match[]): number | null {
  const rounds = roundsIn(matches);
  if (rounds < 1) return null;
  const start = Math.max(0, rounds - 4);
  return matches.every((m) => m.round >= start || m.winner) ? start : null;
}

/** A wire with rounded corners: right, up or down, right. */
function wirePath(x1: number, y1: number, xm: number, y2: number, x2: number) {
  const dy = y2 - y1;
  if (Math.abs(dy) < 0.5) return `M${x1},${y1} H${x2}`;
  const rad = Math.min(12, Math.abs(dy) / 2, (xm - x1) / 2);
  const s = Math.sign(dy);
  return `M${x1},${y1} H${xm - rad} Q${xm},${y1} ${xm},${y1 + s * rad} V${y2 - s * rad} Q${xm},${y2} ${xm + rad},${y2} H${x2}`;
}

/**
 * How far a name has to step down in size (the stylesheet's `data-long`) to fit
 * on its row beside the slot picture, the player's face and the multiplier.
 * Widths are the stylesheet's, in parts of the row's height; a letter of the
 * display face is about 0.7 of its size wide and a figure 0.57.
 */
function fit(name: string, mult: string | null, g: Geometry, tight: boolean): 1 | 2 | undefined {
  const letter = g.rowH * (tight ? 0.56 : 0.4);
  // Padding, the slot picture and the gap after it; then the multiplier and its gap.
  const room = g.colW - g.rowH * (0.35 + 0.74 + 0.16) - (mult ? g.rowH * 0.16 + mult.length * letter * 0.57 : 0);
  const needs = (name.length * 0.7 + 1.6) * letter;
  return needs <= room ? undefined : needs * 0.85 <= room ? 1 : 2;
}

function Row({ match, which, g, tight, faces }: { match: Match; which: 1 | 2; g: Geometry; tight: boolean; faces: Faces }) {
  const player = which === 1 ? match.player1 : match.player2;
  const mult = which === 1 ? match.mult1 : match.mult2;
  const state = !match.winner ? 'open' : match.winner === (which === 1 ? 'p1' : 'p2') ? 'won' : 'lost';
  const empty = !player.name.trim();
  const figure = mult === null ? null : formatMult(mult);
  return (
    <div className="ovb-row" data-state={state} data-empty={empty || undefined}>
      {empty ? <span className="ov-art ov-art--blank" aria-hidden /> : <SlotArt name={player.slot || player.name} src={player.image} />}
      <span className="ovb-who">
        <b data-long={empty ? undefined : fit(player.name, figure, g, tight)}>
          {empty ? 'To be decided' : <Who name={player.name} src={faceOf(faces, player.name)} eager />}
        </b>
        {!tight && !empty && player.slot && <i>{player.slot}</i>}
      </span>
      {figure !== null && <span className="ovb-mult">{figure}</span>}
    </div>
  );
}

export function BattleBracket({ battle, start, faces }: { battle: Battle; start: number; faces: Faces }) {
  const rounds = roundsIn(battle.matches);
  const cols = rounds - start;
  const first = 2 ** (cols - 1);
  const g = GEOMETRY[first] ?? GEOMETRY[8];
  const cardH = g.rowH * 2 + 2;
  const pitch = (c: number) => (cardH + g.gap) * 2 ** c;
  const top = (c: number, i: number) => LABEL_H + (pitch(c) - pitch(0)) / 2 + i * pitch(c);
  const left = (c: number) => c * (g.colW + g.colGap);
  const width = left(cols - 1) + g.colW;
  const height = LABEL_H + first * cardH + (first - 1) * g.gap;

  const champion = championOf(battle.matches);
  const live = currentMatch(battle.matches, battle.upNext)?.id ?? null;
  const matches = battle.matches.filter((m) => m.round >= start);

  const wires = matches
    .filter((m) => m.round < rounds - 1)
    .map((m) => {
      const c = m.round - start;
      const i = m.position;
      const x1 = left(c) + g.colW;
      const into = top(c + 1, Math.floor(i / 2)) + (i % 2 === 0 ? g.rowH / 2 : g.rowH + 2 + g.rowH / 2);
      return { key: m.id, d: wirePath(x1, top(c, i) + cardH / 2, x1 + g.colGap / 2, into, left(c + 1)), lit: Boolean(m.winner) };
    })
    // Lit wires last, so they are drawn over the unlit ones they cross.
    .sort((a, b) => Number(a.lit) - Number(b.lit));

  return (
    <section className="ovb" data-tight={first >= 8 || undefined} style={{ '--row': g.rowH } as CSSProperties}>
      <header className="ovb-head">
        <Art name="emblem" className="ov-mark" eager />
        <b>
          #{battle.number} {battle.name}
        </b>
        {champion ? (
          <span key="champion" className="ovb-crown ov-pop">
            Champion{' '}
            <b>
              <Who name={champion.name} src={faceOf(faces, champion.name)} eager />
            </b>
          </span>
        ) : (
          battle.prize && <span className="ov-chip">Prize: {battle.prize}</span>
        )}
      </header>

      <div className="ovb-canvas" style={{ width: u(width), height: u(height) }}>
        <svg className="ovb-wires" viewBox={`0 0 ${width} ${height}`} aria-hidden>
          {wires.map((w) => (
            <path key={w.key} d={w.d} pathLength={1} data-lit={w.lit || undefined} />
          ))}
        </svg>
        {Array.from({ length: cols }, (_, c) => (
          <p key={c} className="ovb-round" style={{ left: u(left(c)), width: u(g.colW), height: u(LABEL_H) }}>
            {roundLabel(start + c, rounds)}
          </p>
        ))}
        {matches.map((m) => (
          <div
            key={m.id}
            className="ovb-card"
            data-live={m.id === live || undefined}
            style={{ top: u(top(m.round - start, m.position)), left: u(left(m.round - start)), width: u(g.colW), height: u(cardH) }}
          >
            <Row match={m} which={1} g={g} tight={first >= 8} faces={faces} />
            <Row match={m} which={2} g={g} tight={first >= 8} faces={faces} />
          </div>
        ))}
      </div>
    </section>
  );
}
