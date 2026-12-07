/**
 * Everything the site states about Shmeku, Roobet and the leaderboard, in one
 * place. A changed link, code or prize is an edit to this file and nowhere else.
 */

/** Where the site lives. Canonical links and share images are built on it. */
const DOMAIN = 'https://shmekuu.com';

/**
 * A production build is the live site unless told otherwise; set
 * NEXT_PUBLIC_SITE_URL to point a preview or staging build somewhere else.
 */
function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, '');

  return process.env.NODE_ENV === 'production' ? DOMAIN : 'http://localhost:3000';
}

/**
 * The monthly leaderboard: players under the code, ranked by what they wager.
 *
 * `prizes` is what each place pays, first place first. Its length is how many
 * places are paid, and its sum is the pool.
 *
 * `firstMonth` is the day the first month opened; there is nothing before it.
 * Every month after opens on that same day of the month, so one that opened
 * on December 4 closes as January 4 begins, and the next runs to February 4.
 * (Keep the day at 28 or lower, so every month has it.) The clock is EST,
 * which is UTC-5 the year round (`utcOffsetHours`).
 *
 * `weighted` chooses which Roobet figure is ranked. Roobet discounts each bet
 * by the RTP of the game it was placed on and reports the result as the
 * weighted wager; counting that, rather than the raw stake, is what stops the
 * board being farmed on 99%-RTP games. Set it to false to count raw stake.
 */
export const BOARD = {
  prizes: [600, 300, 180, 150, 120, 90, 60],
  weighted: true,
  zone: 'EST',
  utcOffsetHours: -5,
  firstMonth: '2026-12-04',
} as const;

/** The pool is the sum of the prizes; it is not stated twice. */
export const PRIZE_POOL = BOARD.prizes.reduce<number>((sum, prize) => sum + prize, 0);

/** How many places are paid. */
export const PAID_PLACES = BOARD.prizes.length;

export const ROOBET = {
  name: 'Roobet',
  /** Shown to players and copied by the code chip. Must match the link below. */
  code: 'SHMEKU',
  url: 'https://roobet.com/?ref=shmeku',
} as const;

export const SITE = {
  name: 'Shmeku',
  url: resolveSiteUrl(),
  description: `A $${PRIZE_POOL.toLocaleString('en-US')} leaderboard every month on Roobet under code ${ROOBET.code}: the top ${PAID_PLACES} wagerers are paid, from $${BOARD.prizes[0]} for first place.`,
} as const;

/**
 * Where to find Shmeku. An empty string hides that channel everywhere it would
 * have appeared, so a channel that does not exist is never linked.
 */
export const SOCIALS: Record<'kick' | 'x' | 'youtube' | 'discord', string> = {
  kick: 'https://kick.com/shmeku',
  x: 'https://x.com/shmekuuuu',
  youtube: '',
  discord: 'https://discord.gg/njqTqN3JY',
};
