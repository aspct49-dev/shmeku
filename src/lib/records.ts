/**
 * The hall of fame: all-time records, worked out from what the site has stored.
 *
 * Pure functions over the stored shapes, with no clock and no I/O, so every
 * figure on the page can be checked by reading this file against the data.
 * What counts, and what does not:
 *
 *   A hit is one bonus and what it paid over its bet. It comes from four
 *   places: a bonus opened in a hunt, one side of a decided battle match, a
 *   slot call that was played with both its bet and its win entered, and the
 *   bonus on a bingo square. An undecided match is left out, because its
 *   multipliers may still be half typed.
 *
 *   A hunt counts once it is finished and has bonuses.
 *
 *   A battle counts once its bracket is up (live or complete); a draft never
 *   does. A title is winning the final.
 *
 *   A slot is "picked" each time a viewer names it: a battle entry, a slot call
 *   or a bingo entry. How often it won is only said for battle matches, the one
 *   place both the winner and the loser are kept. (A bingo square that misses
 *   is handed to someone new, so its misses are not on record.)
 */

import { squareMultiplier, type Bingo } from './bingo';
import { championOf, roundLabel, roundsIn, seedsOf, winnerOf } from './bracket';
import { bonusMultiplier } from './hunt';
import type { Battle, Hunt, SlotCall } from './types';

export type RecordsInput = { hunts: Hunt[]; battles: Battle[]; calls: SlotCall[]; bingos: Bingo[] };

export type HitSource = 'hunt' | 'battle' | 'call' | 'bingo';

export type Hit = {
  /** What the bonus paid over its bet. */
  mult: number;
  /** Empty when the slot was never written down. */
  slot: string;
  image: string | null;
  /** Whose bonus it was. Null in a hunt: those are the streamer's own. */
  player: string | null;
  source: HitSource;
  /** Where it happened, in words: "Hunt #2 Sunday night hunt". */
  where: string;
  href: string;
  /** Dollars, where they are on record. A battle only keeps the multiplier. */
  bet: number | null;
  payout: number | null;
  /** Milliseconds, or 0 when the record carries no time. */
  at: number;
};

export type HuntRecord = {
  id: string;
  number: number;
  name: string;
  start: number;
  /** What the bonuses paid in total. */
  final: number;
  profit: number;
  /** Everything won over everything bet; null when the bets add up to nothing. */
  x: number | null;
  bonuses: number;
  href: string;
  at: number;
};

export type FighterRecord = {
  name: string;
  /** Finals won. */
  titles: number;
  wins: number;
  played: number;
  /** Their highest multiplier in a decided match. */
  best: number | null;
};

export type BingoRecord = {
  name: string;
  /** Times they held a square on the winning line. */
  lines: number;
  /** Squares of theirs that were paid. */
  squares: number;
};

export type GuesserRecord = {
  name: string;
  /** Hunts where theirs was the closest guess. */
  wins: number;
  /** Berries those wins paid. */
  berries: number;
  /** Guesses made on hunts that have finished. */
  guesses: number;
  /** Their nearest miss, in dollars, and the hunt it was on. */
  closest: number;
  closestHunt: string;
};

export type SlotRecord = {
  slot: string;
  image: string | null;
  provider: string;
  picks: number;
  /** The picks by where they were made. */
  from: { battle: number; call: number; bingo: number };
  /** Battle matches played on it, and how many of those it won. */
  matches: number;
  matchWins: number;
  /** The most it has paid over its bet on any of those picks. */
  best: number | null;
};

export type Totals = {
  battles: number;
  matches: number;
  hunts: number;
  bonuses: number;
  /** Dollars paid by every bonus opened in a hunt. */
  huntWinnings: number;
  calls: number;
  bingos: number;
  squares: number;
  guesses: number;
};

export type Hall = {
  totals: Totals;
  /** Every hit, biggest multiplier first. */
  hits: Hit[];
  /** The hits with a dollar payout on record, biggest payout first. */
  payouts: Hit[];
  hunts: HuntRecord[];
  fighters: FighterRecord[];
  bingo: BingoRecord[];
  guessers: GuesserRecord[];
  slots: SlotRecord[];
};

/* ----------------------------------------------------------------- helpers */

/** Battles are stamped in seconds and everything else in milliseconds. */
const toMs = (t: number | null | undefined) => (!t ? 0 : t < 1e11 ? t * 1000 : t);

const keyOf = (name: string) => name.trim().toLowerCase();

/** Looks a record up by a case-blind key, making it the first time. */
function entry<T>(map: Map<string, T>, name: string, make: () => T): T {
  const key = keyOf(name);
  let found = map.get(key);
  if (!found) {
    found = make();
    map.set(key, found);
  }
  return found;
}

const inPlay = (b: Battle) => b.status === 'live' || b.status === 'complete';

/* -------------------------------------------------------------------- hits */

export function allHits({ hunts, battles, calls, bingos }: RecordsInput): Hit[] {
  const hits: Hit[] = [];

  for (const h of hunts) {
    for (const b of h.bonuses) {
      const mult = bonusMultiplier(b);
      if (mult === null || mult <= 0) continue;
      hits.push({
        mult,
        slot: b.game,
        image: b.image,
        player: null,
        source: 'hunt',
        where: `Hunt #${h.number} ${h.name}`,
        href: `/bonus-hunts?h=${h.id}`,
        bet: b.bet,
        payout: b.payout,
        at: toMs(h.finishedAt ?? h.createdAt),
      });
    }
  }

  for (const battle of battles) {
    if (!inPlay(battle)) continue;
    const rounds = roundsIn(battle.matches);
    for (const m of battle.matches) {
      if (!m.winner) continue;
      const sides = [
        [m.player1, m.mult1],
        [m.player2, m.mult2],
      ] as const;
      for (const [fighter, mult] of sides) {
        if (mult === null || mult <= 0 || !fighter.name.trim()) continue;
        hits.push({
          mult,
          slot: fighter.slot,
          image: fighter.image ?? null,
          player: fighter.name,
          source: 'battle',
          where: `${battle.name}, ${roundLabel(m.round, rounds).toLowerCase()}`,
          href: `/battles?b=${battle.id}`,
          bet: null,
          payout: null,
          at: toMs(battle.completedAt ?? battle.createdAt),
        });
      }
    }
  }

  for (const c of calls) {
    if (c.status !== 'done' || c.win === null || !c.bet || c.win <= 0) continue;
    hits.push({
      mult: c.win / c.bet,
      slot: c.slot,
      image: c.image,
      player: c.name,
      source: 'call',
      where: 'Slot call',
      href: '/calls',
      bet: c.bet,
      payout: c.win,
      at: toMs(c.doneAt ?? c.at),
    });
  }

  for (const bingo of bingos) {
    for (const s of bingo.squares) {
      const mult = squareMultiplier(s);
      if (!s.player || mult === null || mult <= 0) continue;
      hits.push({
        mult,
        slot: s.player.slot,
        image: s.player.image,
        player: s.player.name,
        source: 'bingo',
        where: `Bingo #${bingo.number} ${bingo.name}`,
        href: `/bingo?b=${bingo.id}`,
        bet: s.bet,
        payout: s.payout,
        at: toMs(bingo.completedAt ?? bingo.createdAt),
      });
    }
  }

  // The older of two equal hits set the record first.
  return hits.sort((a, b) => b.mult - a.mult || a.at - b.at);
}

/* ------------------------------------------------------------------- hunts */

export function huntRecords(hunts: Hunt[]): HuntRecord[] {
  return hunts
    .filter((h) => h.status === 'finished' && h.bonuses.length > 0)
    .map((h) => {
      const final = h.bonuses.reduce((sum, b) => sum + (b.payout ?? 0), 0);
      const bet = h.bonuses.reduce((sum, b) => sum + b.bet, 0);
      return {
        id: h.id,
        number: h.number,
        name: h.name,
        start: h.startBalance,
        final,
        profit: final - h.startBalance,
        x: bet > 0 ? final / bet : null,
        bonuses: h.bonuses.length,
        href: `/bonus-hunts?h=${h.id}`,
        at: toMs(h.finishedAt ?? h.createdAt),
      };
    })
    .sort((a, b) => b.final - a.final || a.at - b.at);
}

/* ----------------------------------------------------------------- battles */

export function fighterRecords(battles: Battle[]): FighterRecord[] {
  const byName = new Map<string, FighterRecord>();
  const of = (name: string) => entry(byName, name, () => ({ name, titles: 0, wins: 0, played: 0, best: null }));

  for (const battle of battles) {
    if (!inPlay(battle)) continue;
    for (const m of battle.matches) {
      const winner = winnerOf(m);
      if (!winner) continue;
      const sides = [
        [m.player1, m.mult1],
        [m.player2, m.mult2],
      ] as const;
      for (const [fighter, mult] of sides) {
        if (!fighter.name.trim()) continue;
        const record = of(fighter.name);
        record.played += 1;
        if (fighter === winner) record.wins += 1;
        if (mult !== null && (record.best === null || mult > record.best)) record.best = mult;
      }
    }
    const champion = battle.status === 'complete' ? championOf(battle.matches) : null;
    if (champion?.name.trim()) of(champion.name).titles += 1;
  }

  return [...byName.values()]
    .filter((f) => f.wins > 0)
    .sort((a, b) => b.titles - a.titles || b.wins - a.wins || (b.best ?? 0) - (a.best ?? 0) || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------- bingo */

export function bingoRecords(bingos: Bingo[]): BingoRecord[] {
  const byName = new Map<string, BingoRecord>();
  const of = (name: string) => entry(byName, name, () => ({ name, lines: 0, squares: 0 }));

  for (const bingo of bingos) {
    for (const s of bingo.squares) {
      if (!s.paid || !s.player) continue;
      const record = of(s.player.name);
      record.squares += 1;
      if (bingo.line?.includes(s.index)) record.lines += 1;
    }
  }

  return [...byName.values()].sort((a, b) => b.lines - a.lines || b.squares - a.squares || a.name.localeCompare(b.name));
}

/* ----------------------------------------------------------------- guesses */

export function guesserRecords(hunts: Hunt[]): GuesserRecord[] {
  const byName = new Map<string, GuesserRecord>();
  const of = (name: string) => entry(byName, name, () => ({ name, wins: 0, berries: 0, guesses: 0, closest: Infinity, closestHunt: '' }));

  for (const h of hunts) {
    if (h.status !== 'finished' || h.bonuses.length === 0) continue;
    const final = h.bonuses.reduce((sum, b) => sum + (b.payout ?? 0), 0);
    for (const g of h.guesses) {
      const record = of(g.name);
      record.guesses += 1;
      const gap = Math.abs(g.amount - final);
      if (gap < record.closest) {
        record.closest = gap;
        record.closestHunt = h.name;
      }
    }
    if (h.winner) {
      const record = of(h.winner.name);
      record.wins += 1;
      record.berries += h.winner.paid;
      // A winner is on record even if the guess itself has since been cleared.
      const gap = Math.abs(h.winner.amount - final);
      if (gap < record.closest) {
        record.closest = gap;
        record.closestHunt = h.name;
      }
    }
  }

  return [...byName.values()].sort((a, b) => b.wins - a.wins || a.closest - b.closest || b.berries - a.berries || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------- slots */

export function slotRecords({ battles, calls, bingos }: Omit<RecordsInput, 'hunts'>): SlotRecord[] {
  const bySlot = new Map<string, SlotRecord>();
  const of = (slot: string, image: string | null | undefined, provider: string | undefined) => {
    const record = entry(bySlot, slot, () => ({
      slot: slot.trim(),
      image: null,
      provider: '',
      picks: 0,
      from: { battle: 0, call: 0, bingo: 0 },
      matches: 0,
      matchWins: 0,
      best: null,
    }));
    // The first picture and provider that turn up are kept.
    record.image ??= image ?? null;
    record.provider ||= provider ?? '';
    return record;
  };
  const raise = (record: SlotRecord, mult: number | null) => {
    if (mult !== null && mult > 0 && (record.best === null || mult > record.best)) record.best = mult;
  };

  for (const battle of battles) {
    if (battle.status === 'draft') continue;
    // The viewers who entered, or, for a bracket typed in by hand, its first round.
    const picked = battle.entrants.length > 0 ? battle.entrants : seedsOf(battle.matches).filter((f) => f.name.trim());
    for (const p of picked) {
      if (!p.slot.trim()) continue;
      const record = of(p.slot, p.image, p.provider);
      record.picks += 1;
      record.from.battle += 1;
    }
    if (!inPlay(battle)) continue;
    for (const m of battle.matches) {
      const winner = winnerOf(m);
      if (!winner) continue;
      const sides = [
        [m.player1, m.mult1],
        [m.player2, m.mult2],
      ] as const;
      for (const [fighter, mult] of sides) {
        if (!fighter.slot.trim()) continue;
        const record = of(fighter.slot, fighter.image, fighter.provider);
        record.matches += 1;
        if (fighter === winner) record.matchWins += 1;
        raise(record, mult);
      }
    }
  }

  for (const c of calls) {
    if (!c.slot.trim()) continue;
    const record = of(c.slot, c.image, c.provider);
    record.picks += 1;
    record.from.call += 1;
    if (c.status === 'done' && c.win !== null && c.bet) raise(record, c.win / c.bet);
  }

  for (const bingo of bingos) {
    const holders = bingo.squares.flatMap((s) => (s.player ? [{ entry: s.player, mult: squareMultiplier(s) }] : []));
    for (const { entry: e, mult } of [...bingo.pool.map((p) => ({ entry: p, mult: null })), ...holders]) {
      if (!e.slot.trim()) continue;
      const record = of(e.slot, e.image, e.provider);
      record.picks += 1;
      record.from.bingo += 1;
      raise(record, mult);
    }
  }

  return [...bySlot.values()]
    .filter((s) => s.picks > 0)
    .sort((a, b) => b.picks - a.picks || b.matchWins - a.matchWins || (b.best ?? 0) - (a.best ?? 0) || a.slot.localeCompare(b.slot));
}

/* ------------------------------------------------------------------ totals */

export function totals({ hunts, battles, calls, bingos }: RecordsInput): Totals {
  const opened = hunts.flatMap((h) => h.bonuses).filter((b) => b.payout !== null);
  return {
    battles: battles.filter((b) => b.status === 'complete').length,
    matches: battles.filter(inPlay).reduce((sum, b) => sum + b.matches.filter((m) => m.winner).length, 0),
    hunts: hunts.filter((h) => h.status === 'finished').length,
    bonuses: opened.length,
    huntWinnings: opened.reduce((sum, b) => sum + (b.payout ?? 0), 0),
    calls: calls.filter((c) => c.status === 'done').length,
    bingos: bingos.filter((b) => b.status === 'complete').length,
    squares: bingos.reduce((sum, b) => sum + b.squares.filter((s) => s.paid).length, 0),
    guesses: hunts.reduce((sum, h) => sum + h.guesses.length, 0),
  };
}

/* --------------------------------------------------------------- the whole */

export function hallOfFame(input: RecordsInput): Hall {
  const hits = allHits(input);
  return {
    totals: totals(input),
    hits,
    payouts: hits.filter((h) => h.payout !== null).sort((a, b) => (b.payout ?? 0) - (a.payout ?? 0) || a.at - b.at),
    hunts: huntRecords(input.hunts),
    fighters: fighterRecords(input.battles),
    bingo: bingoRecords(input.bingos),
    guessers: guesserRecords(input.hunts),
    slots: slotRecords(input),
  };
}

/** Whether there is anything at all to show. */
export const hallIsEmpty = (hall: Hall) =>
  hall.hits.length === 0 && hall.hunts.length === 0 && hall.fighters.length === 0 && hall.bingo.length === 0 && hall.guessers.length === 0 && hall.slots.length === 0;
