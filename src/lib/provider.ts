/**
 * Provider battles: the data shape and the rules both the server and the pages use.
 *
 * Viewers enter with a slot (`!crew sweet bonanza` in chat, or on the site) and
 * sail with everyone else who picked a slot from the same provider. A
 * semi-final draws two to four providers and a few players from each; every
 * player's slot gets one bonus, and the crew whose multipliers add up highest
 * goes through. A second semi-final finds their opponents, and the final is
 * played by the same players on the same slots, from nothing.
 */

import { sameViewer } from './bingo';

export { sameViewer };

/** open: taking entries, nothing drawn. live: a semi-final is drawn. complete: finished. */
export type ProviderStatus = 'open' | 'live' | 'complete';

export type RoundId = 'semi1' | 'semi2' | 'final';

export type ProviderEntry = {
  /** `kick-<Kick user id>`; null for an entry an admin typed in. */
  userId: string | null;
  name: string;
  avatar: string | null;
  /** Always a title from the slot catalogue: the provider comes from it. */
  slot: string;
  provider: string;
  image: string | null;
  at: number;
};

/** An entry on a crew, with the bonus played for it in this round; null until it has been played. */
export type ProviderMember = ProviderEntry & { bet: number | null; payout: number | null };

export type ProviderTeam = {
  provider: string;
  members: ProviderMember[];
  /** In the final: the semi-final this crew won. */
  from?: 'semi1' | 'semi2';
};

export type ProviderRound = {
  id: RoundId;
  teams: ProviderTeam[];
  /** The winning crew's place in `teams`; null until every result is in and the round is decided. */
  winner: number | null;
  /** True when the crews were level on everything and an admin chose the winner. */
  picked: boolean;
  /** The player a roll chose to be played next, as places in `teams` and `members`. Null or missing: they are played in order. */
  upNext?: { team: number; member: number } | null;
};

/** Berries the site paid, and to whom. Kept so nobody is paid twice for one battle. */
export type ProviderPayout = { name: string; berries: number };

export type ProviderBattle = {
  id: string;
  number: number;
  name: string;
  /** Shown on the site as typed. */
  prize: string;
  /** Berries the site pays each member of the winning crew. 0 for none. */
  berries: number;
  /** Players on each crew, 1 to 5. */
  teamSize: number;
  /** The most crews a semi-final takes, 2 to 4. */
  maxTeams: number;
  status: ProviderStatus;
  /** Everyone waiting to be drawn, oldest first. */
  pool: ProviderEntry[];
  /** The semi-finals in the order they were drawn, then the final. */
  rounds: ProviderRound[];
  /** Where the winning crew stands: a round, and a place in its `teams`. Null while there is no winner. */
  champion: { round: RoundId; team: number } | null;
  /** How many different viewers have been part of it. */
  entered: number;
  createdAt: number;
  completedAt: number | null;
  paidOut?: ProviderPayout[];
};

export const TEAM_SIZES = [1, 2, 3, 4, 5] as const;
export const TEAM_LIMITS = [2, 3, 4] as const;
export const ROUND_NAMES: Record<RoundId, string> = { semi1: 'Semi-Final 1', semi2: 'Semi-Final 2', final: 'The Final' };

/* ---------------------------------------------------------------- scoring */

export const memberMultiplier = (m: ProviderMember) => (m.payout !== null && m.bet ? m.payout / m.bet : null);

/** A crew's score: its members' multipliers added up. Bonuses not played yet count for nothing. */
export const teamScore = (t: ProviderTeam) => t.members.reduce((sum, m) => sum + (memberMultiplier(m) ?? 0), 0);

/** The crew's best single multiplier: what splits two crews with the same score. */
export const teamBest = (t: ProviderTeam) => t.members.reduce((top, m) => Math.max(top, memberMultiplier(m) ?? 0), 0);

export const teamPlayed = (t: ProviderTeam) => t.members.filter((m) => m.payout !== null).length;
export const roundPlayed = (r: ProviderRound) => r.teams.reduce((sum, t) => sum + teamPlayed(t), 0);
export const roundSize = (r: ProviderRound) => r.teams.reduce((sum, t) => sum + t.members.length, 0);
export const roundDone = (r: ProviderRound) => r.teams.length > 0 && roundPlayed(r) === roundSize(r);

const level = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/**
 * Who is in front once every result is in: the highest score, and between
 * equal scores the best single multiplier. One place means the round is
 * decided; more than one means they are level on both, and an admin picks.
 * Empty while results are still missing.
 */
export function leaders(round: ProviderRound): number[] {
  if (!roundDone(round)) return [];
  const marks = round.teams.map((t, i) => ({ i, score: teamScore(t), best: teamBest(t) }));
  const top = marks.reduce((a, b) => (level(a.score, b.score) ? (b.best > a.best ? b : a) : b.score > a.score ? b : a));
  return marks.filter((m) => level(m.score, top.score) && level(m.best, top.best)).map((m) => m.i);
}

/** Every member of a round whose bonus has not been played yet. */
export function membersToPlay(round: ProviderRound): { team: number; member: number }[] {
  return round.teams.flatMap((t, team) => t.members.flatMap((m, member) => (m.payout === null ? [{ team, member }] : [])));
}

/**
 * The member whose bonus is played next in a round: the one a roll chose while
 * their bonus is still to play, else crew by crew, top to bottom.
 */
export function nextMember(round: ProviderRound): { team: number; member: number } | null {
  const rolled = round.upNext;
  if (rolled && round.teams[rolled.team]?.members[rolled.member]?.payout === null) return { team: rolled.team, member: rolled.member };
  for (let t = 0; t < round.teams.length; t++) {
    const m = round.teams[t].members.findIndex((x) => x.payout === null);
    if (m >= 0) return { team: t, member: m };
  }
  return null;
}

/* ------------------------------------------------------------- the battle */

export const roundOf = (b: ProviderBattle, id: RoundId) => b.rounds.find((r) => r.id === id) ?? null;
export const semisOf = (b: ProviderBattle) => b.rounds.filter((r) => r.id !== 'final');
export const finalOf = (b: ProviderBattle) => roundOf(b, 'final');
export const winnerOf = (r: ProviderRound | null): ProviderTeam | null => (r && r.winner !== null ? (r.teams[r.winner] ?? null) : null);

/** The round being played: the first one, in order, that is not decided yet. */
export const currentRound = (b: ProviderBattle) => b.rounds.find((r) => r.winner === null) ?? null;

export const championOf = (b: ProviderBattle): ProviderTeam | null => (b.champion ? (roundOf(b, b.champion.round)?.teams[b.champion.team] ?? null) : null);

/** Entries are taken until both semi-finals are drawn: after that nobody else can be picked. */
export const takingEntries = (b: ProviderBattle) => b.status !== 'complete' && !finalOf(b) && semisOf(b).length < 2;

/** The pool by provider, the biggest crew first. */
export function crewsWaiting(pool: ProviderEntry[]): { provider: string; entries: ProviderEntry[] }[] {
  const by = new Map<string, ProviderEntry[]>();
  for (const e of pool) by.set(e.provider, [...(by.get(e.provider) ?? []), e]);
  return [...by].map(([provider, entries]) => ({ provider, entries })).sort((a, b) => b.entries.length - a.entries.length || a.provider.localeCompare(b.provider));
}

/** Everyone on a crew in any round, each viewer once. */
export function crewMembers(b: ProviderBattle): ProviderMember[] {
  const seen = new Set<string>();
  return b.rounds.flatMap((r) => r.teams.flatMap((t) => t.members)).filter((m) => !seen.has(m.name.toLowerCase()) && seen.add(m.name.toLowerCase()));
}
