/**
 * The shapes the server stores and the pages show. Types only, so both the
 * server modules and the browser components can import this file.
 */

/* ---------------------------------------------------------------- account */

export type KickProfile = { id: string; username: string; avatar: string | null };

/** What the session cookie holds: who signed in with Kick. */
export type Session = { id: string; kick: KickProfile; signedInAt: number };

export type Player = {
  id: string;
  name: string;
  avatar: string | null;
  kick: KickProfile;
  /** The Roobet username prizes are sent to. The player types it in. */
  roobet: string | null;
  firstSeen: number;
  lastSeen: number;
};

/** What the browser is told about the visitor. */
export type Me = {
  user: Session | null;
  admin: boolean;
  mod: boolean;
  berries: number;
  roobet: string | null;
  /** False until a Kick app's id and secret are in the server's .env. */
  kickReady: boolean;
};

/* ------------------------------------------------------------------- shop */

export const SHOP_ART = ['chest-shut', 'chest-open', 'coin', 'hat', 'map', 'emblem'] as const;
export type ShopArt = (typeof SHOP_ART)[number];

export type ShopItem = {
  id: string;
  name: string;
  blurb: string;
  /** Price in Berries. */
  cost: number;
  /** How many are left; null is no limit. */
  stock: number | null;
  art: ShopArt;
  /** An https picture that replaces the drawn art, or null. */
  image: string | null;
  /** The prize is paid on Roobet, so the buyer needs a Roobet name on file. */
  needsRoobet: boolean;
  hidden: boolean;
  order: number;
};

export type OrderStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type ShopOrder = {
  id: string;
  userId: string;
  kick: string;
  roobet: string | null;
  itemId: string;
  itemName: string;
  cost: number;
  note: string;
  status: OrderStatus;
  at: number;
  decidedAt: number | null;
  decidedBy: string | null;
  reason: string;
};

export type ClaimStatus = 'pending' | 'paid' | 'rejected';

/** A prize someone says they won, and where to send it. Seen by them and the admins only. */
export type Claim = {
  id: string;
  userId: string;
  kick: string;
  /** What they won, in their own words. */
  prize: string;
  roobet: string;
  discord: string;
  status: ClaimStatus;
  at: number;
  decidedAt: number | null;
  decidedBy: string | null;
  /** Why it was turned down. The claimant sees it. */
  reason: string;
};

export type BerryEntry = {
  id: string;
  at: number;
  kick: string;
  delta: number;
  kind: 'admin' | 'redeem' | 'refund' | 'hunt' | 'bingo' | 'provider' | 'chat' | 'sub' | 'wager';
  reason: string;
  by: string;
};

export type Purse = { name: string; balance: number; earned: number };

/** One way of earning Berries on stream, as it is said to a viewer: "1 per message", and the small print under it. */
export type EarnRule = { title: string; amount: number; per: string; note: string };

/* ------------------------------------------------------------ bonus hunts */

export type HuntStatus = 'collecting' | 'opening' | 'finished';

export type Bonus = {
  id: string;
  game: string;
  provider: string;
  /** The slot's picture from the slot catalogue; null for a title typed by hand. */
  image: string | null;
  /** A short label such as "Super Bonus"; empty for none. */
  badge: string;
  bet: number;
  /** What the bonus paid; null until it is opened (0 is a real result). */
  payout: number | null;
  note: string;
};

export type Guess = { userId: string; name: string; avatar: string | null; amount: number; at: number };

export type Hunt = {
  id: string;
  number: number;
  name: string;
  startBalance: number;
  status: HuntStatus;
  bonuses: Bonus[];
  /** Whether viewers may guess the final balance, and what the closest wins. */
  guessing: boolean;
  guessPrize: number;
  guesses: Guess[];
  /** Set when the hunt finishes. `paid` is the Berries already sent. */
  winner: { userId: string; name: string; amount: number; paid: number } | null;
  createdAt: number;
  finishedAt: number | null;
  /** The id of the bonus a roll chose to be opened next. Null or missing: they are opened in order. */
  upNext?: string | null;
};

/* ---------------------------------------------------------------- battles */

/** A bracket player and the slot they play; provider and image come from the slot catalogue. */
export type Fighter = { name: string; slot: string; provider?: string; image?: string };

export type Match = {
  id: string;
  round: number;
  position: number;
  player1: Fighter;
  player2: Fighter;
  /** The multiplier each player's bonus paid; null until entered. */
  mult1: number | null;
  mult2: number | null;
  winner: 'p1' | 'p2' | null;
};

export type Entrant = {
  userId: string | null;
  name: string;
  avatar: string | null;
  slot: string;
  provider: string;
  image: string | null;
  at: number;
};

/** draft: hidden. open: on the site, taking entries. live: the bracket is up. complete: has a champion. */
export type BattleStatus = 'draft' | 'open' | 'live' | 'complete';

export type Battle = {
  id: string;
  number: number;
  name: string;
  prize: string;
  size: number;
  status: BattleStatus;
  entrants: Entrant[];
  matches: Match[];
  createdAt: number;
  completedAt: number | null;
  /** The id of the match a roll chose to be played next. Null or missing: the bracket is played in order. */
  upNext?: string | null;
  /** The match decided last and when, in milliseconds: the stream widget shows its result for a moment before moving on. */
  decided?: { matchId: string; at: number } | null;
};

/* ------------------------------------------------------------- slot calls */

/** waiting: in the queue. playing: on stream now (one at a time). done: played. skipped: passed over. */
export type CallStatus = 'waiting' | 'playing' | 'done' | 'skipped';

/** A slot a viewer asked for, with `!call <slot>` in chat or on the site. */
export type SlotCall = {
  id: string;
  /** `kick-<Kick user id>`; null for a call an admin typed in. */
  userId: string | null;
  name: string;
  /** The caller's Kick profile picture, when the call came with one. Missing on calls made before pictures were kept. */
  avatar?: string | null;
  slot: string;
  provider: string;
  image: string | null;
  /** False when the title is not in the slot catalogue and was kept as typed. */
  matched: boolean;
  at: number;
  status: CallStatus;
  /** Filled in when the call has been played; null until then. */
  bet: number | null;
  win: number | null;
  doneAt: number | null;
};

export type SlotCalls = {
  /** Whether viewers may call right now. */
  open: boolean;
  /** Whether the bot talks about calls in chat. */
  announce: boolean;
  calls: SlotCall[];
};

/* ------------------------------------------------------------------ admin */

export type Mod = { kick: string; name: string; addedBy: string; at: number };
export type Activity = { id: string; at: number; actor: string; text: string };
