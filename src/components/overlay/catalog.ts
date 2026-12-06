/**
 * The stream overlays: what each one shows, its options, and the browser-source
 * size it is drawn for. Read by the overlay pages (to size themselves and read
 * their options) and by the admin section that hands out their links, so the
 * two cannot disagree. Plain data and functions: safe on the server and in the
 * browser.
 */

export type Query = Record<string, string | string[] | undefined>;
export type Size = { w: number; h: number };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** A whole number from the address, kept inside its limits; the fallback when it is missing or not a number. */
export function numberIn(q: Query, key: string, fallback: number, min: number, max: number): number {
  const raw = first(q[key]).trim();
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

export const flagIn = (q: Query, key: string) => ['1', 'true', 'yes', 'on'].includes(first(q[key]).trim().toLowerCase());
export const wordIn = (q: Query, key: string) => first(q[key]).trim().toLowerCase();

/** Whether something that ended at `at` (unix seconds or milliseconds) is still inside its hold. */
export function stillFresh(at: number | null | undefined, minutes: number): boolean {
  if (!at) return false;
  return Date.now() - (at < 1e11 ? at * 1000 : at) < minutes * 60_000;
}

/* ---------------------------------------------------------------- options */

export type NumberOption = { key: string; kind: 'number'; label: string; fallback: number; min: number; max: number; /** Only counts while this flag is on. */ needs?: string };
export type FlagOption = { key: string; kind: 'flag'; label: string };
/** The first choice is the default, and is left out of the link. */
export type ChoiceOption = { key: string; kind: 'choice'; label: string; choices: { value: string; label: string }[] };
export type OverlayOption = NumberOption | FlagOption | ChoiceOption;

export const readNumber = (q: Query, o: NumberOption) => numberIn(q, o.key, o.fallback, o.min, o.max);

export const CALL_ROWS: NumberOption = { key: 'rows', kind: 'number', label: 'Calls listed under the one playing', fallback: 4, min: 0, max: 8 };
export const HUNT_LIST: FlagOption = { key: 'list', kind: 'flag', label: 'Add the list of bonuses, which follows the one being opened' };
export const HUNT_ROWS: NumberOption = { key: 'rows', kind: 'number', label: 'Bonuses in view in the list', fallback: 6, min: 3, max: 12, needs: 'list' };
export const BATTLE_VIEW: ChoiceOption = {
  key: 'view',
  kind: 'choice',
  label: 'View',
  choices: [
    { value: 'card', label: 'Versus card' },
    { value: 'bracket', label: 'Whole bracket' },
  ],
};
export const BOARD_ROWS: NumberOption = { key: 'rows', kind: 'number', label: 'Places shown', fallback: 7, min: 3, max: 10 };
/** How long a finished hunt, battle or bingo keeps its result on screen. */
export const HOLD: NumberOption = { key: 'hold', kind: 'number', label: 'Minutes the result stays up afterwards', fallback: 10, min: 0, max: 120 };

/* --------------------------------------------------------------- overlays */

export type Overlay = {
  id: string;
  name: string;
  path: string;
  /** One line each: what is on it, and when it is on screen at all. */
  shows: string;
  appears: string;
  note?: string;
  options: OverlayOption[];
  /** The box it is drawn for, in pixels: what to type into the browser source. */
  size: (q: Query) => Size;
};

const BY_ID = {
  calls: {
    id: 'calls',
    name: 'Slot Calls',
    path: '/overlay/calls',
    shows: 'The call being played now, with its slot art and who called it, and the next few calls in the queue.',
    appears: 'While calls are open, or while a call is playing or waiting. Empty once calls are closed and the queue is done.',
    options: [CALL_ROWS],
    size: (q) => ({ w: 560, h: 260 + readNumber(q, CALL_ROWS) * 72 }),
  },
  hunt: {
    id: 'hunt',
    name: 'Bonus Hunt',
    path: '/overlay/hunt',
    shows: 'The hunt in progress: start cost, winnings, how many bonuses are opened, the multiplier needed to break even, the bonus being opened now and the best win.',
    appears: 'From the moment a hunt is created until it is finished, then the final result for a few minutes.',
    options: [HUNT_LIST, HUNT_ROWS, HOLD],
    size: (q) => ({ w: 560, h: 500 + (flagIn(q, HUNT_LIST.key) ? 26 + readNumber(q, HUNT_ROWS) * 48 : 0) }),
  },
  battle: {
    id: 'battle',
    name: 'Slot Battle',
    path: '/overlay/battle',
    shows: 'The match on now as a versus card: both players, their slots, the round, and each multiplier as you enter it. The champion once the final is decided.',
    appears: 'While a battle is taking entries or being played, then the champion for a few minutes.',
    note: 'The whole bracket is drawn for a full 1920 by 1080 scene and holds up to 16 players, which is as many as stay readable on stream. A battle of 32 shows the versus card until its first round is over, then the bracket from the round of 16.',
    options: [BATTLE_VIEW, HOLD],
    size: (q) => (wordIn(q, BATTLE_VIEW.key) === 'bracket' ? { w: 1920, h: 1080 } : { w: 800, h: 284 }),
  },
  bingo: {
    id: 'bingo',
    name: 'Slot Bingo',
    path: '/overlay/bingo',
    shows: 'The three by three board: each square with its slot art, who holds it, the multiplier it hit and a Paid stamp, the winning line, and how many of the nine are paid. While entries are open it shows the chat command to enter.',
    appears: 'While a bingo is taking entries or being played, then the finished board for a few minutes.',
    options: [HOLD],
    size: () => ({ w: 720, h: 778 }),
  },
  leaderboard: {
    id: 'leaderboard',
    name: 'Leaderboard',
    path: '/overlay/leaderboard',
    shows: 'The top of the monthly wager leaderboard: each place, the masked player name, what they have wagered and what the place pays.',
    appears: 'Whenever the leaderboard has players on it.',
    options: [BOARD_ROWS],
    size: (q) => ({ w: 560, h: 80 + readNumber(q, BOARD_ROWS) * 74 }),
  },
} satisfies Record<string, Overlay>;

export const OVERLAYS: Overlay[] = Object.values(BY_ID);

export const sizeOf = (id: keyof typeof BY_ID, q: Query): Size => BY_ID[id].size(q);
