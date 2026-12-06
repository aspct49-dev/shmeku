/** Wagers run to five figures; the cents are noise unless asked for. */
export function formatMoney(n: number, opts: { cents?: boolean } = {}): string {
  return (
    '$' +
    n.toLocaleString('en-US', {
      minimumFractionDigits: opts.cents ? 2 : 0,
      maximumFractionDigits: opts.cents ? 2 : 0,
    })
  );
}

export const formatCount = (n: number) => n.toLocaleString('en-US');

/**
 * A player's name as the public sees it: the opening of it, then stars.
 * Never more than half the name, so a short one is not given away whole.
 */
export function maskUsername(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return '***';
  const keep = Math.max(1, Math.min(4, Math.floor(clean.length / 2)));
  return clean.slice(0, keep) + '***';
}

/** One month of the leaderboard, from the instant it opens to the instant it closes. */
export interface Period {
  start: Date;
  end: Date;
}

/** `date` moved by the board's UTC offset, so its UTC fields read as the board's clock. */
const onBoardClock = (date: Date, offsetHours: number) => new Date(date.getTime() + offsetHours * 3_600_000);

/** "January 1": a day as it falls on the board's clock, not the reader's. */
export function dayLabel(date: Date, offsetHours: number): string {
  return onBoardClock(date, offsetHours).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

/** "December": the month a period covers, on the board's clock. */
export function monthLabel(period: Period, offsetHours: number): string {
  return onBoardClock(period.start, offsetHours).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
}

export const ordinal = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;
