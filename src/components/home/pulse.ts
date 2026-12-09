import { paidCount, type Bingo } from '@/lib/bingo';
import { championOf, currentMatch, decidedCount, roundLabel, roundsIn } from '@/lib/bracket';
import { huntStats } from '@/lib/hunt';
import type { Battle, Hunt, SlotCalls } from '@/lib/types';

/**
 * What is on at this moment, read once from the four stream features so the
 * live board and the chart under it say the same thing. Nothing here is
 * stored or invented: every field is a count or a row from the tables.
 *
 * For each feature there is what is on now (or null) and the last one that
 * finished (or null), which is what the board falls back to between streams.
 */

/** Battles are stamped in seconds and everything else in milliseconds. */
const toMs = (t: number | null | undefined) => (!t ? 0 : t < 1e11 ? t * 1000 : t);

const newest = <T,>(list: T[], at: (item: T) => number | null | undefined): T | null =>
  list.reduce<T | null>((top, item) => (top === null || toMs(at(item)) > toMs(at(top)) ? item : top), null);

export function readPulse({ hunts, battles, bingos, calls }: { hunts: Hunt[]; battles: Battle[]; bingos: Bingo[]; calls: SlotCalls }) {
  const hunt = hunts.find((h) => h.status !== 'finished') ?? null;
  const lastHunt = newest(
    hunts.filter((h) => h.status === 'finished' && h.bonuses.length > 0),
    (h) => h.finishedAt ?? h.createdAt,
  );

  const battle = battles.find((b) => b.status === 'live') ?? battles.find((b) => b.status === 'open') ?? null;
  const lastBattle = newest(
    battles.filter((b) => b.status === 'complete'),
    (b) => b.completedAt ?? b.createdAt,
  );
  const rounds = battle ? roundsIn(battle.matches) : 0;
  const match = battle?.status === 'live' ? currentMatch(battle.matches, battle.upNext) : null;

  const bingo = bingos.find((b) => b.status === 'live') ?? bingos.find((b) => b.status === 'open') ?? null;
  const lastBingo = newest(
    bingos.filter((b) => b.status === 'complete'),
    (b) => b.completedAt ?? b.createdAt,
  );

  const playing = calls.calls.find((c) => c.status === 'playing') ?? null;
  const waiting = calls.calls.filter((c) => c.status === 'waiting').length;
  const lastCall = newest(
    calls.calls.filter((c) => c.status === 'done'),
    (c) => c.doneAt ?? c.at,
  );

  return {
    hunt: hunt && { hunt, stats: huntStats(hunt) },
    lastHunt: lastHunt && { hunt: lastHunt, stats: huntStats(lastHunt) },
    huntsFinished: hunts.filter((h) => h.status === 'finished').length,

    battle: battle && {
      battle,
      match,
      round: match ? roundLabel(match.round, rounds) : null,
      decided: decidedCount(battle.matches),
    },
    lastBattle: lastBattle && { battle: lastBattle, champion: championOf(lastBattle.matches) },
    battlesPlayed: battles.filter((b) => b.status === 'complete').length,

    bingo: bingo && { bingo, paid: paidCount(bingo.squares) },
    lastBingo,
    bingosPlayed: bingos.filter((b) => b.status === 'complete').length,

    calls: { open: calls.open, playing, waiting, last: lastCall, played: calls.calls.filter((c) => c.status === 'done').length },

    /** True while any of the four has something on. */
    anyLive: Boolean(hunt || battle || bingo || calls.open || playing),
  };
}

export type Pulse = ReturnType<typeof readPulse>;
