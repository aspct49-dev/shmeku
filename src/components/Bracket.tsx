'use client';

import { useEffect, useState, type CSSProperties } from 'react';

import { championOf, currentMatch, formatMult, matchReady, matchScored, matchesInRound, roundLabel, roundsIn, winnerOf } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import type { Fighter, Match } from '@/lib/types';
import { Who } from './Avatar';
import { SlotPicker, SlotThumb } from './SlotPicker';

/**
 * The battle bracket, drawn once for both audiences:
 *   mode 'view'  the public page
 *   mode 'edit'  the admin: names, slots and multipliers typed straight into
 *                the cards, Decide and Undo on each card's foot
 *
 * The geometry is computed, not laid out by CSS: each round's cards sit centred
 * between the two that feed them (which depends on 2^round), and the wires are
 * drawn from the same numbers, so the lines always meet the cards. Card edges
 * are shadows for the same reason: a border would eat into the computed sizes.
 */

export type BracketHandlers = {
  /** Edit a player in place: a first-round name, or any undecided player's slot. */
  onPlayer: (matchId: string, which: 1 | 2, patch: Partial<Fighter>) => void;
  onMult: (matchId: string, which: 1 | 2, value: number | null) => void;
  onDecide: (matchId: string) => void;
  onReset: (matchId: string) => void;
};

type Geometry = { rowH: number; footH: number; colW: number; colGap: number; baseGap: number; labelH: number; champH: number };

const EDIT: Geometry = { rowH: 62, footH: 32, colW: 288, colGap: 38, baseGap: 16, labelH: 30, champH: 78 };

/** The public bracket: small ones are drawn large, a 32 is drawn tight enough to fit the page. */
function viewGeometry(rounds: number): Geometry {
  const base = { footH: 0, baseGap: 16, labelH: 30, champH: 78 };
  if (rounds <= 2) return { ...base, rowH: 58, colW: 260, colGap: 36 };
  if (rounds === 3) return { ...base, rowH: 54, colW: 226, colGap: 32 };
  if (rounds === 4) return { ...base, rowH: 48, colW: 186, colGap: 28 };
  return { ...base, rowH: 44, colW: 160, colGap: 22, baseGap: 12 };
}

const cardH = (g: Geometry) => g.rowH * 2 + 1 + g.footH;
const pitch = (g: Geometry, r: number) => (cardH(g) + g.baseGap) * 2 ** r;
const cardTop = (g: Geometry, r: number, i: number) => g.labelH + (pitch(g, r) - pitch(g, 0)) / 2 + i * pitch(g, r);
const cardMid = (g: Geometry, r: number, i: number) => cardTop(g, r, i) + (g.rowH * 2 + 1) / 2;
const rowMid = (g: Geometry, r: number, i: number, row: number) => cardTop(g, r, i) + (row === 0 ? g.rowH / 2 : g.rowH + 1 + g.rowH / 2);
const colX = (g: Geometry, r: number) => r * (g.colW + g.colGap);

/** A wire with rounded corners: right, up or down, right. */
function wirePath(x1: number, y1: number, xm: number, y2: number, x2: number) {
  const dy = y2 - y1;
  if (Math.abs(dy) < 0.5) return `M${x1},${y1} H${x2}`;
  const rad = Math.min(8, Math.abs(dy) / 2, (xm - x1) / 2);
  const s = Math.sign(dy);
  return `M${x1},${y1} H${xm - rad} Q${xm},${y1} ${xm},${y1 + s * rad} V${y2 - s * rad} Q${xm},${y2} ${xm + rad},${y2} H${x2}`;
}

function Wires({ matches, rounds, g, width, height, crowned }: { matches: Match[]; rounds: number; g: Geometry; width: number; height: number; crowned: boolean }) {
  const lines: { key: string; d: string; lit: boolean }[] = [];
  for (let r = 0; r < rounds - 1; r++) {
    const x1 = colX(g, r) + g.colW;
    const x2 = colX(g, r + 1);
    matchesInRound(matches, r).forEach((m, i) => {
      lines.push({ key: m.id, d: wirePath(x1, cardMid(g, r, i), x1 + g.colGap / 2, rowMid(g, r + 1, Math.floor(i / 2), i % 2), x2), lit: Boolean(m.winner) });
    });
  }
  const y = cardMid(g, rounds - 1, 0);
  lines.push({ key: 'final', d: `M${colX(g, rounds - 1) + g.colW},${y} H${colX(g, rounds)}`, lit: crowned });
  // Lit wires last, so they are drawn over the unlit ones they cross.
  lines.sort((a, b) => Number(a.lit) - Number(b.lit));
  return (
    <svg className="br-wires" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      {lines.map((l) => (
        <path key={l.key} d={l.d} pathLength={1} data-lit={l.lit || undefined} />
      ))}
    </svg>
  );
}

/** A multiplier field that keeps what is typed ("1.") and follows changes from outside (an undo). */
function MultInput({ value, label, onChange, onEnter }: { value: number | null; label: string; onChange: (v: number | null) => void; onEnter: () => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    setText((t) => {
      const typed = Number(t.replace(/,/g, ''));
      if (value === null) return t.trim() !== '' && Number.isFinite(typed) ? '' : t;
      return typed === value ? t : String(value);
    });
  }, [value]);
  return (
    <span className="br-mult-in">
      <input
        value={text}
        inputMode="decimal"
        placeholder="0"
        aria-label={label}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.,]/g, '');
          setText(t);
          const n = Number(t.replace(/,/g, ''));
          onChange(t.trim() === '' || !Number.isFinite(n) ? null : n);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter();
        }}
      />
      <span aria-hidden>x</span>
    </span>
  );
}

/** Admin: the player's slot as its name (press to change, × to clear), or the search. */
function SlotCell({ player, onPlayer }: { player: Fighter; onPlayer: (patch: Partial<Fighter>) => void }) {
  const [editing, setEditing] = useState(false);
  if (player.slot && !editing)
    return (
      <span className="br-slot-set">
        <button type="button" className="br-slot-btn" onClick={() => setEditing(true)} title="Change the slot">
          {player.slot}
        </button>
        <button type="button" className="br-slot-x" aria-label={`Clear ${player.name}'s slot`} onClick={() => onPlayer({ slot: '', provider: undefined, image: undefined })}>
          ×
        </button>
      </span>
    );
  return (
    <SlotPicker
      compact
      autoFocus={editing}
      ariaLabel={`${player.name}'s slot`}
      placeholder={player.slot || 'Pick a slot'}
      onCancel={() => setEditing(false)}
      onPick={(slot) => {
        onPlayer({ slot: slot.name, provider: slot.provider || undefined, image: slot.img });
        setEditing(false);
      }}
    />
  );
}

function Row({ match, which, g, handlers, faces }: { match: Match; which: 1 | 2; g: Geometry; handlers?: BracketHandlers; faces?: Faces }) {
  const player = which === 1 ? match.player1 : match.player2;
  const mult = which === 1 ? match.mult1 : match.mult2;
  const state = !match.winner ? 'open' : match.winner === (which === 1 ? 'p1' : 'p2') ? 'won' : 'lost';
  const empty = !player.name.trim();
  const open = Boolean(handlers) && !match.winner;
  const who = empty ? (match.round === 0 ? `Player ${which}` : 'To be decided') : player.name;

  return (
    <div className="br-row" data-state={state} data-empty={empty || undefined} style={{ height: g.rowH }}>
      {empty ? <span className="slot-art slot-art--blank br-art" aria-hidden /> : <SlotThumb className="br-art" name={player.slot || player.name} src={player.image} />}
      <span className="br-who">
        {/* First-round names are typed in; later rounds are filled by results. */}
        {open && match.round === 0 ? (
          <input
            className="br-name-in"
            value={player.name}
            placeholder={`Player ${which}`}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            aria-label={`Match ${match.position + 1}, player ${which}`}
            onChange={(e) => handlers?.onPlayer(match.id, which, { name: e.target.value.slice(0, 40) })}
          />
        ) : (
          <span className="br-name">{empty ? who : <Who name={who} src={faceOf(faces, who)} />}</span>
        )}
        {open && !empty ? (
          <SlotCell player={player} onPlayer={(patch) => handlers?.onPlayer(match.id, which, patch)} />
        ) : (
          <span className="br-slot">{empty ? '' : player.slot || (match.winner ? '' : 'Slot to be picked')}</span>
        )}
      </span>
      {open && !empty ? (
        <MultInput
          value={mult}
          label={`${player.name}'s multiplier`}
          onChange={(v) => handlers?.onMult(match.id, which, v)}
          // Enter on the second multiplier ends the match there and then.
          onEnter={() => handlers?.onDecide(match.id)}
        />
      ) : (
        <span className="br-mult">{mult === null ? '' : formatMult(mult)}</span>
      )}
    </div>
  );
}

function Card({ match, g, live, handlers, faces }: { match: Match; g: Geometry; live: boolean; handlers?: BracketHandlers; faces?: Faces }) {
  const ready = matchReady(match);
  return (
    <div
      className="br-card"
      data-live={live || undefined}
      data-waiting={!ready || undefined}
      style={{ top: cardTop(g, match.round, match.position), left: colX(g, match.round), width: g.colW, height: cardH(g) }}
    >
      <Row match={match} which={1} g={g} handlers={handlers} faces={faces} />
      <span className="br-rule" aria-hidden />
      <Row match={match} which={2} g={g} handlers={handlers} faces={faces} />
      {live && !handlers && <span className="br-live-tag">Live</span>}
      {handlers && (
        <div className="br-foot" style={{ height: g.footH }}>
          {match.winner ? (
            <button type="button" className="br-foot-btn br-foot-btn--undo" onClick={() => handlers.onReset(match.id)}>
              {winnerOf(match)?.name} won. Undo
            </button>
          ) : ready && matchScored(match) ? (
            <button type="button" className="br-foot-btn" title="It is decided by itself a few seconds after the last multiplier is typed" onClick={() => handlers.onDecide(match.id)}>
              Decide now
            </button>
          ) : (
            <span className="br-foot-note">{!ready ? (match.round === 0 ? 'Enter both players' : 'Waiting for players') : 'Enter both multipliers'}</span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * A knockout bracket with wires. Pass `handlers` and it becomes the admin's
 * editor. `upNext` is the match a roll chose to be played next, if any.
 * `faces` are the players' Kick profile pictures, by name; without them a
 * player gets the first letter of their name.
 */
export function Bracket({ matches, handlers, upNext, faces }: { matches: Match[]; handlers?: BracketHandlers; upNext?: string | null; faces?: Faces }) {
  const rounds = roundsIn(matches);
  if (!rounds) return null;
  const g = handlers ? EDIT : viewGeometry(rounds);
  const champion = championOf(matches);
  const live = currentMatch(matches, upNext)?.id ?? null;
  const first = 2 ** (rounds - 1);
  const width = colX(g, rounds) + g.colW;
  const height = g.labelH + first * cardH(g) + (first - 1) * g.baseGap;

  return (
    <div className="br" data-mode={handlers ? 'edit' : 'view'} data-tight={(!handlers && rounds >= 5) || undefined} style={{ '--br-art': `${Math.round(g.rowH * 0.7)}px` } as CSSProperties}>
      <div className="br-canvas" style={{ width, height }}>
        <Wires matches={matches} rounds={rounds} g={g} width={width} height={height} crowned={Boolean(champion)} />
        {Array.from({ length: rounds }, (_, r) => (
          <p key={r} className="br-round" style={{ left: colX(g, r), width: g.colW, height: g.labelH }}>
            {roundLabel(r, rounds)}
          </p>
        ))}
        <p className="br-round" data-champ style={{ left: colX(g, rounds), width: g.colW, height: g.labelH }}>
          Champion
        </p>
        {matches.map((m) => (
          <Card key={m.id} match={m} g={g} live={m.id === live} handlers={handlers} faces={faces} />
        ))}
        <div
          className="br-champ"
          data-crowned={Boolean(champion) || undefined}
          style={{ top: cardMid(g, rounds - 1, 0) - g.champH / 2, left: colX(g, rounds), width: g.colW, height: g.champH }}
        >
          {champion ? (
            <>
              <SlotThumb className="br-art" name={champion.slot || champion.name} src={champion.image} />
              <span className="br-who">
                <span className="br-champ-name">
                  <Who name={champion.name} src={faceOf(faces, champion.name)} />
                </span>
                {champion.slot && <span className="br-slot">{champion.slot}</span>}
              </span>
            </>
          ) : (
            <span className="br-who">
              <span className="br-champ-name">To be decided</span>
              <span className="br-slot">Winner of the final</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
