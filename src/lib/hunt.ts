/**
 * Bonus hunt maths, shared by the server and the pages.
 *
 * A hunt buys bonuses (collecting), opens them one by one (opening), and ends
 * (finished). Its final balance is what the bonuses paid in total.
 */

import type { Bonus, Guess, Hunt } from './types';

export const HUNT_STATUSES = ['collecting', 'opening', 'finished'] as const;

/** Badges offered when a bonus is added; any other short text is a custom badge. */
export const HUNT_BADGES = ['Super Bonus', '5 Scatter', 'Max Level'];

export const bonusMultiplier = (b: Bonus) => (b.payout !== null && b.bet > 0 ? b.payout / b.bet : null);

export type HuntStats = {
  count: number;
  opened: number;
  remaining: number;
  totalBet: number;
  /** The final balance once every bonus is open. */
  totalWon: number;
  profit: number;
  /** The average multiplier across every bonus that gets the start cost back. */
  breakEven: number | null;
  /** The multiplier still needed on the unopened bonuses, given what has been won. */
  liveBreakEven: number | null;
  /** The multiplier of the bonuses opened so far: won over bet. */
  average: number | null;
  /** The money each unopened bonus must pay, on average, to break even. */
  avgRequired: number | null;
  /** The money paid per opened bonus. */
  currentAverage: number | null;
  /** Everything won over everything bet. */
  totalX: number | null;
  /** The biggest payout, and the biggest multiplier. */
  bestWin: Bonus | null;
  luckyWin: Bonus | null;
  /** Index of the bonus being opened now (the one a roll chose, else the first unopened), or -1. */
  current: number;
};

export function huntStats(hunt: Hunt): HuntStats {
  const opened = hunt.bonuses.filter((b) => b.payout !== null);
  const waiting = hunt.bonuses.filter((b) => b.payout === null);
  const sum = (list: Bonus[], of: (b: Bonus) => number) => list.reduce((s, b) => s + of(b), 0);
  const totalBet = sum(hunt.bonuses, (b) => b.bet);
  const totalWon = sum(opened, (b) => b.payout ?? 0);
  const openedBet = sum(opened, (b) => b.bet);
  const waitingBet = sum(waiting, (b) => b.bet);
  const toGo = Math.max(0, hunt.startBalance - totalWon);
  const rolled = hunt.upNext ? hunt.bonuses.findIndex((b) => b.id === hunt.upNext && b.payout === null) : -1;

  let bestWin: Bonus | null = null;
  let luckyWin: Bonus | null = null;
  for (const b of opened) {
    const paid = b.payout ?? 0;
    if (paid <= 0) continue; // a bonus that paid nothing is nobody's best
    if (!bestWin || paid > (bestWin.payout ?? 0)) bestWin = b;
    if (b.bet > 0 && (!luckyWin || paid / b.bet > (luckyWin.payout ?? 0) / luckyWin.bet)) luckyWin = b;
  }

  return {
    count: hunt.bonuses.length,
    opened: opened.length,
    remaining: waiting.length,
    totalBet,
    totalWon,
    profit: totalWon - hunt.startBalance,
    breakEven: totalBet > 0 && hunt.startBalance > 0 ? hunt.startBalance / totalBet : null,
    liveBreakEven: waitingBet > 0 ? toGo / waitingBet : null,
    average: openedBet > 0 ? totalWon / openedBet : null,
    avgRequired: waiting.length > 0 ? toGo / waiting.length : null,
    currentAverage: opened.length > 0 ? totalWon / opened.length : null,
    totalX: totalBet > 0 && opened.length > 0 ? totalWon / totalBet : null,
    bestWin,
    luckyWin,
    // The bonus a roll chose while it is still unopened, else the first unopened one.
    current: hunt.status !== 'opening' ? -1 : rolled >= 0 ? rolled : hunt.bonuses.findIndex((b) => b.payout === null),
  };
}

/** The guess nearest the final balance; a tie goes to whoever guessed first. */
export function closestGuess(guesses: Guess[], final: number): Guess | null {
  let best: Guess | null = null;
  for (const g of guesses) {
    const gap = Math.abs(g.amount - final);
    const bestGap = best ? Math.abs(best.amount - final) : Infinity;
    if (gap < bestGap || (gap === bestGap && best && g.at < best.at)) best = g;
  }
  return best;
}

/** Guesses from lowest to highest, the way the board lists them. */
export const sortedGuesses = (guesses: Guess[]) => [...guesses].sort((a, b) => a.amount - b.amount || a.at - b.at);
