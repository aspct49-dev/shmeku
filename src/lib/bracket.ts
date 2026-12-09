/**
 * Knockout brackets: the maths, shared by the server and the pages.
 *
 * A battle has `size` players (4, 8, 16 or 32), so log2(size) rounds. A match's
 * id is `${round}-${position}`; round 0 is paired in the order the players were
 * drawn. Match (r, p) feeds (r + 1, p ÷ 2): even positions the top side, odd
 * the bottom. Deciding a match always sends the higher multiplier through, and
 * a tie goes to player 1. The admin edits a bracket in the browser with these
 * same functions; the server settles whatever it is sent, so a saved bracket is
 * always consistent.
 */

import type { Fighter, Match } from './types';

export const BRACKET_SIZES = [4, 8, 16, 32];
export const isBracketSize = (n: number) => BRACKET_SIZES.includes(n);

const blank = (): Fighter => ({ name: '', slot: '' });

export const roundsIn = (matches: Match[]) => matches.reduce((max, m) => Math.max(max, m.round + 1), 0);
export const matchesInRound = (matches: Match[], round: number) =>
  matches.filter((m) => m.round === round).sort((a, b) => a.position - b.position);
export const matchReady = (m: Match) => m.player1.name.trim() !== '' && m.player2.name.trim() !== '';
export const matchScored = (m: Match) => m.mult1 !== null && m.mult2 !== null;
const sideByMultiplier = (m: Match): 'p1' | 'p2' => ((m.mult1 ?? 0) >= (m.mult2 ?? 0) ? 'p1' : 'p2');

export const winnerOf = (m: Match) => (m.winner === 'p1' ? m.player1 : m.winner === 'p2' ? m.player2 : null);
export const decidedCount = (matches: Match[]) => matches.filter((m) => m.winner).length;

/** Round-0 players in seed order: seed i plays in match i / 2. */
export const seedsOf = (matches: Match[]) => matchesInRound(matches, 0).flatMap((m) => [m.player1, m.player2]);

/** Seed i's first-round match and side. */
export const seedPlace = (i: number): { matchId: string; which: 1 | 2 } => ({ matchId: `0-${Math.floor(i / 2)}`, which: i % 2 === 0 ? 1 : 2 });

export function updatePlayer(matches: Match[], matchId: string, which: 1 | 2, patch: Partial<Fighter>): Match[] {
  const key = which === 1 ? 'player1' : 'player2';
  return matches.map((m) => (m.id === matchId ? { ...m, [key]: { ...m[key], ...patch } } : m));
}

export function setMultiplier(matches: Match[], matchId: string, which: 1 | 2, value: number | null): Match[] {
  return matches.map((m) => (m.id === matchId ? { ...m, [which === 1 ? 'mult1' : 'mult2']: value } : m));
}

/** An empty bracket; `players` fill round 0 in order. */
export function buildBracket(size: number, players: Fighter[] = []): Match[] {
  const rounds = Math.log2(size);
  const matches: Match[] = [];
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < size / 2 ** (r + 1); i++) {
      matches.push({
        id: `${r}-${i}`,
        round: r,
        position: i,
        player1: r === 0 ? { ...(players[i * 2] ?? blank()) } : blank(),
        player2: r === 0 ? { ...(players[i * 2 + 1] ?? blank()) } : blank(),
        mult1: null,
        mult2: null,
        winner: null,
      });
    }
  }
  return matches;
}

/**
 * Make a bracket consistent, round by round. A later round's players are the
 * winners of the two matches feeding it; a side whose player changes loses its
 * multiplier and the match its result. A result only stands on a match with
 * both players and both multipliers, and always for the higher one. Undoing a
 * match is clearing its winner and settling: every round it fed unwinds, while
 * its own multipliers stay in their fields to be corrected. A player keeps the
 * slot they came through with unless another was picked for the later round.
 */
export function settle(input: Match[]): Match[] {
  const rounds = roundsIn(input);
  const byId = new Map(input.map((m) => [m.id, { ...m }]));
  for (let r = 0; r < rounds; r++) {
    for (const m of matchesInRound([...byId.values()], r)) {
      if (r > 0) {
        const feeders = [byId.get(`${r - 1}-${m.position * 2}`), byId.get(`${r - 1}-${m.position * 2 + 1}`)];
        feeders.forEach((feeder, side) => {
          const key = side === 0 ? 'player1' : 'player2';
          const multKey = side === 0 ? 'mult1' : 'mult2';
          const from = feeder ? winnerOf(feeder) : null;
          const current = m[key];
          if (!from) {
            if (current.name || current.slot || m[multKey] !== null) {
              m[key] = blank();
              m[multKey] = null;
              m.winner = null;
            }
          } else if (current.name !== from.name) {
            m[key] = { ...from };
            m[multKey] = null;
            m.winner = null;
          } else if (!current.slot && from.slot) {
            m[key] = { ...from };
          }
        });
      }
      if (m.winner && (!matchReady(m) || !matchScored(m))) m.winner = null;
      if (m.winner) m.winner = sideByMultiplier(m);
    }
  }
  return input.map((m) => byId.get(m.id)!);
}

/** Decide a match on its multipliers and carry the winner forward. */
export function decideMatch(matches: Match[], matchId: string): Match[] {
  const m = matches.find((x) => x.id === matchId);
  if (!m || m.winner || !matchReady(m) || !matchScored(m)) return matches;
  return settle(matches.map((x) => (x.id === matchId ? { ...x, winner: sideByMultiplier(x) } : x)));
}

/** Undo a decided match and everything it fed. */
export const resetMatch = (matches: Match[], matchId: string) =>
  settle(matches.map((m) => (m.id === matchId ? { ...m, winner: null } : m)));

export function championOf(matches: Match[]): Fighter | null {
  const final = matches.find((m) => m.round === roundsIn(matches) - 1);
  return final ? winnerOf(final) : null;
}

/** Every match that can be played now: both players in, no result yet. */
export const playableMatches = (matches: Match[]) => matches.filter((m) => !m.winner && matchReady(m));

/**
 * The next match to play: the one a roll chose (`rolled`, the battle's
 * `upNext`) while it can still be played, else the earliest with both players
 * and no result.
 */
export const currentMatch = (matches: Match[], rolled?: string | null) =>
  playableMatches(matches).find((m) => m.id === rolled) ??
  playableMatches(matches).sort((a, b) => a.round - b.round || a.position - b.position)[0] ??
  null;

/* --------------------------------------------- two people on one bracket */

/** One match's changes: only the fields named are touched. */
export type MatchEdit = {
  id: string;
  player1?: { name: string; slot: string };
  player2?: { name: string; slot: string };
  mult1?: number | null;
  mult2?: number | null;
  winner?: 'p1' | 'p2' | null;
};

/** Text as the server keeps it: one space between words, none around them. */
export const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const samePlayer = (a: Fighter, b: Fighter) => tidy(a.name) === tidy(b.name) && tidy(a.slot) === tidy(b.slot);

/** What `now` changes in `then`, match by match and field by field: the body of a save. */
export function matchEdits(then: Match[], now: Match[]): MatchEdit[] {
  const before = new Map(then.map((m) => [m.id, m]));
  const out: MatchEdit[] = [];
  for (const m of now) {
    const was = before.get(m.id);
    if (!was) continue;
    const edit: MatchEdit = { id: m.id };
    if (!samePlayer(was.player1, m.player1)) edit.player1 = { name: m.player1.name, slot: m.player1.slot };
    if (!samePlayer(was.player2, m.player2)) edit.player2 = { name: m.player2.name, slot: m.player2.slot };
    if (was.mult1 !== m.mult1) edit.mult1 = m.mult1;
    if (was.mult2 !== m.mult2) edit.mult2 = m.mult2;
    if (was.winner !== m.winner) edit.winner = m.winner;
    if (Object.keys(edit).length > 1) out.push(edit);
  }
  return out;
}

/**
 * The streamer and a mod can run one bracket from two browsers. `mine` is this
 * browser's copy, `seen` the server's copy it was last in step with, `theirs`
 * the server's copy now. Whatever was not changed here since `seen` follows
 * the server, so the other person's multipliers appear; whatever was changed
 * here stays as typed and is saved next. Settled, so the mix can stand.
 */
export function mergeMatches(seen: Match[], mine: Match[], theirs: Match[]): Match[] {
  const was = new Map(seen.map((m) => [m.id, m]));
  const here = new Map(mine.map((m) => [m.id, m]));
  return settle(
    theirs.map((s) => {
      const b = was.get(s.id);
      const l = here.get(s.id);
      if (!b || !l) return s;
      // A first-round name the server only tidied keeps its spaces here, so a word being typed is not cut short.
      const typing = s.round === 0 && !s.winner;
      const side = (key: 'player1' | 'player2'): Fighter =>
        !samePlayer(b[key], l[key]) ? l[key] : typing && tidy(s[key].name) === tidy(l[key].name) ? { ...s[key], name: l[key].name } : s[key];
      return {
        ...s,
        player1: side('player1'),
        player2: side('player2'),
        mult1: b.mult1 === l.mult1 ? s.mult1 : l.mult1,
        mult2: b.mult2 === l.mult2 ? s.mult2 : l.mult2,
        winner: b.winner === l.winner ? s.winner : l.winner,
      };
    }),
  );
}

export function roundLabel(round: number, rounds: number): string {
  const fromEnd = rounds - 1 - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semi-Finals';
  if (fromEnd === 2) return 'Quarter-Finals';
  return `Round of ${2 ** (rounds - round)}`;
}

/** "12.5x" / "1,250x"; a dash for none. */
export const formatMult = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '–'
    : `${n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 2 })}x`;
