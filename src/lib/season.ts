import { BOARD } from './site';

/**
 * The season the site is dressed for. A season swaps the scenes (the hero and
 * the flag) and the emblem for a set painted for it: the same ship and the
 * same skull, in that season's weather and that season's hat.
 *
 * Each season needs its own art in /public/art, named with the season on the
 * end: hero-christmas.webp and .mp4, flag-christmas.webp and .mp4, and
 * emblem-christmas.webp; and its share picture in /public, og-christmas.jpg.
 * A season is added by painting that set and listing its dates here; outside
 * every season the plain set is shown.
 *
 * Dates are month and day on the leaderboard's clock, both ends included, and
 * a season may run over New Year.
 */
export const SEASONS = [{ id: 'christmas', from: [12, 1], to: [1, 6] }] as const;

export type Season = (typeof SEASONS)[number]['id'];

/** The season on at `at`, or null for none. */
export function seasonAt(at: Date = new Date()): Season | null {
  // SEASON=christmas (or any listed season) forces one, and SEASON=none forces none: for looking at a set out of season.
  const forced = process.env.SEASON?.trim().toLowerCase();
  if (forced === 'none') return null;
  const named = SEASONS.find((s) => s.id === forced);
  if (named) return named.id;

  const local = new Date(at.getTime() + BOARD.utcOffsetHours * 3_600_000);
  const today = (local.getUTCMonth() + 1) * 100 + local.getUTCDate();
  for (const s of SEASONS) {
    const from = s.from[0] * 100 + s.from[1];
    const to = s.to[0] * 100 + s.to[1];
    if (from <= to ? today >= from && today <= to : today >= from || today <= to) return s.id;
  }
  return null;
}

/** A scene's or the emblem's file name in a season: "hero" is "hero-christmas" at Christmas. */
export const inSeason = <T extends string>(name: T, season: Season | null) => (season ? (`${name}-${season}` as const) : name);
