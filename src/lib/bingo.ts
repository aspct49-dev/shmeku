/**
 * Slot bingo: the data shape and the rules both the server and the pages use.
 *
 * Viewers enter with a slot (`!bingo sweet bonanza` in chat, or on the site).
 * Nine entries are drawn onto a 3×3 board and the streamer plays each square's
 * slot. A bonus that reaches the bingo's target multiplier makes its square
 * PAID; one that misses is replaced by someone new from the pool, and the
 * player it replaced may enter again. Three paid squares in a row, a column or
 * a diagonal is BINGO.
 */

/** open: taking entries, no board yet. live: the board is drawn and being played. complete: finished. */
export type BingoStatus = 'open' | 'live' | 'complete';

export type BingoEntry = {
  /** `kick-<Kick user id>`; null for an entry an admin typed in. */
  userId: string | null;
  name: string;
  avatar: string | null;
  slot: string;
  provider: string;
  /** The slot's picture from the slot catalogue, or null. */
  image: string | null;
  at: number;
};

/** Berries the site paid, and to whom. Kept so nobody is paid twice for the same square or line. */
export type BingoPayout = { name: string; berries: number };

/** A bonus that missed the target: who played it and what it did. */
export type BingoMiss = { player: BingoEntry; bet: number; payout: number };

export type BingoSquare = {
  /** 0 to 8, row by row. */
  index: number;
  /** Who holds the square now; null on an empty square. */
  player: BingoEntry | null;
  /** The bonus played for the current holder; null until it has been played. */
  bet: number | null;
  payout: number | null;
  /** True once the square's bonus reached the target. A paid square is never replaced. */
  paid: boolean;
  /** The names this square went through before its current holder, oldest first. */
  replaced: string[];
  /** The Berries paid for this square so far. A name in here is never paid for it again. */
  paidOut?: BingoPayout[];
  /** The miss that brought the current holder in, kept until their own bonus is played so it can be undone. */
  lastMiss?: BingoMiss | null;
};

export type Bingo = {
  id: string;
  number: number;
  name: string;
  /** Shown on the site as typed: what a paid square wins, and what the line wins. */
  squarePrize: string;
  linePrize: string;
  /** Berries paid by the site itself: to each paid square, and to each player on the winning line. 0 for none. */
  squareBerries: number;
  lineBerries: number;
  /** The multiplier (payout over bet) a bonus must reach for its square to be paid. */
  target: number;
  status: BingoStatus;
  /** Everyone waiting for a square, oldest first. */
  pool: BingoEntry[];
  /** Nine squares once the board is drawn; empty before. */
  squares: BingoSquare[];
  /** The winning line as square indexes, or null. */
  line: number[] | null;
  /** How many different viewers have entered. */
  entered: number;
  createdAt: number;
  completedAt: number | null;
  /** The Berries paid for the winning line so far. A name in here is never paid for the line again. */
  linePaidOut?: BingoPayout[];
  /** The square a roll chose to be played next (0 to 8). Null or missing: no roll stands, and the first square still waiting is next. */
  upNext?: number | null;
  /** When that roll was made, in milliseconds: the stream widget and the admin's board play the roll out after it. */
  rolledAt?: number | null;
};

export const BINGO_SIZE = 9;

/** Rows, columns, then the two diagonals. */
export const BINGO_LINES: readonly (readonly number[])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export const squareMultiplier = (s: BingoSquare) => (s.payout !== null && s.bet ? s.payout / s.bet : null);

export const paidCount = (squares: BingoSquare[]) => squares.filter((s) => s.paid).length;

/** Played and missed, with nobody waiting to take the square: it shows the miss until someone can. */
export const squareMissed = (s: BingoSquare) => s.player !== null && s.payout !== null && !s.paid;

/** Held, and its bonus not played yet. */
export const squareWaiting = (s: BingoSquare) => s.player !== null && s.payout === null && !s.paid;

/**
 * The square whose bonus is played next: the one a roll chose (`rolled`, the
 * bingo's `upNext`) while it is still waiting, else the first one, row by row,
 * still waiting. Null when none is.
 */
export const nextSquare = (squares: BingoSquare[], rolled?: number | null): BingoSquare | null =>
  squares.find((s) => s.index === rolled && squareWaiting(s)) ?? squares.find(squareWaiting) ?? null;

/** The way a roll's light goes round the board: along the top, down, back along the bottom, up, and into the middle. Every step is to a neighbour. */
export const ROLL_ORDER: readonly number[] = [0, 1, 2, 5, 8, 7, 6, 3, 4];

/**
 * A roll, played out: the squares its light visits, ending on the one the roll
 * chose, and when it reaches each, in milliseconds from its first step. It goes
 * twice round the whole board and on to the chosen square, quick at first and
 * slowing to a stop, which takes four and a half to six and a half seconds. Chance has
 * already chosen by then, on the server: this only shows it. The path is worked
 * out from the roll's own time, so everyone who draws it draws the same one.
 */
export function rollPath(chosen: number, rolledAt: number): { index: number; at: number }[] {
  const n = ROLL_ORDER.length;
  const start = Math.abs(Math.trunc(rolledAt)) % n;
  const end = Math.max(0, ROLL_ORDER.indexOf(chosen));
  const hops = 2 * n + ((end - start + n) % n);
  const path: { index: number; at: number }[] = [];
  let at = 0;
  for (let i = 0; i <= hops; i++) {
    path.push({ index: ROLL_ORDER[(start + i) % n], at: Math.round(at) });
    at += 80 + 520 * (i / hops) ** 2.2;
  }
  return path;
}

/** The same viewer by Kick id or by Kick name, so chat and the site cannot enter someone twice. */
export const sameViewer = (entry: { userId: string | null; name: string }, who: { userId: string | null; name: string }) =>
  (who.userId !== null && entry.userId === who.userId) || entry.name.toLowerCase() === who.name.toLowerCase();

/** The Berries a name has been paid out of a list of payouts. */
export const berriesPaidTo = (payouts: BingoPayout[] | undefined, name: string) =>
  (payouts ?? []).filter((p) => p.name.toLowerCase() === name.toLowerCase()).reduce((sum, p) => sum + p.berries, 0);

/** The first complete line of paid squares, or null. */
export function findLine(squares: BingoSquare[]): number[] | null {
  const paid = new Set(squares.filter((s) => s.paid).map((s) => s.index));
  const line = BINGO_LINES.find((l) => l.every((i) => paid.has(i)));
  return line ? [...line] : null;
}
