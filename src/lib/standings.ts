import 'server-only';

import { maskUsername, type Period } from './format';
import { fetchRoobetRows, roobetToken } from './roobet';
import { BOARD } from './site';

/**
 * The monthly leaderboard: players under the code, ranked by what they wagered
 * in a calendar month on EST. The top places are paid (see BOARD.prizes).
 *
 * Standings are read live from Roobet for any month asked for, the one running
 * or one that has closed, so last month's final table is simply that month's
 * standings: nothing is stored here.
 */

export interface Entrant {
  /** Masked. The real name never leaves the server. */
  name: string;
  wagered: number;
}

export interface Standings {
  /** Ranked, highest wager first. */
  entrants: Entrant[];
  /**
   * `live`    read from Roobet just now
   * `sample`  no token in development: invented rows, labelled as such on the page
   * `empty`   no token in production, or Roobet could not be reached
   */
  source: 'live' | 'sample' | 'empty';
}

const OFFSET = BOARD.utcOffsetHours * 3_600_000;

/** The instant the first month opened: midnight on the board's clock. */
const FIRST_START = new Date(Date.parse(`${BOARD.firstMonth}T00:00:00Z`) - OFFSET);

/**
 * The month `at` falls in, on the board's clock. Anything before the first
 * month counts as the first, since there was none before it to belong to.
 */
export function periodAt(at: Date = new Date()): Period {
  const local = new Date(Math.max(at.getTime(), FIRST_START.getTime()) + OFFSET);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  return { start: new Date(Date.UTC(y, m, 1) - OFFSET), end: new Date(Date.UTC(y, m + 1, 1) - OFFSET) };
}

export const currentPeriod = () => periodAt();

/** The month before `period`, or null if `period` is the first. */
export function previousPeriod(period: Period): Period | null {
  if (period.start.getTime() <= FIRST_START.getTime()) return null;
  return periodAt(new Date(period.start.getTime() - 1));
}

/**
 * Stand-in standings for local development without a token, so the layout can
 * be judged with rows in it. Never served by a production build: an invented
 * player on a live board is a lie about who is winning.
 */
function sampleEntrants(): Entrant[] {
  const names = [
    'SaltyDog', 'RedTide', 'Kraken88', 'Mizzenmast', 'Barnacle', 'GoldTooth', 'Cutlass', 'Tidecaller',
    'Rumrunner', 'Marlin', 'Driftwood', 'Compass', 'Stormy', 'Bosun', 'Lanternfish', 'Halyard',
  ];
  return names.map((name, i) => ({ name: maskUsername(name), wagered: Math.round(32_983 * Math.pow(0.78, i) * 100) / 100 }));
}

export async function getStandings(period: Period = currentPeriod()): Promise<Standings> {
  if (!roobetToken()) {
    return process.env.NODE_ENV !== 'production' ? { entrants: sampleEntrants(), source: 'sample' } : { entrants: [], source: 'empty' };
  }

  try {
    const rows = await fetchRoobetRows(period.start, period.end);
    const entrants = rows
      .filter((r) => r.username)
      .map((r) => ({
        name: maskUsername(r.username),
        wagered: (BOARD.weighted ? r.weightedWagered : undefined) ?? r.wagered ?? 0,
      }))
      // Someone who has not wagered this month is not on the board.
      .filter((e) => e.wagered > 0)
      .sort((a, b) => b.wagered - a.wagered);

    return { entrants, source: 'live' };
  } catch (err) {
    console.error('[leaderboard] Roobet read failed:', err instanceof Error ? err.message : err);
    return { entrants: [], source: 'empty' };
  }
}
