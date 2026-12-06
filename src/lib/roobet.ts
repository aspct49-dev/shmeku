import 'server-only';

/**
 * Roobet affiliate stats.
 *
 * The bearer token must never reach the browser, so this module is server-only.
 * There is no separate affiliate id to configure: the `id` claim inside the JWT
 * says whose players the token may read, so it is taken from the token itself.
 */

const ENDPOINT = 'https://roobetconnect.com/affiliate/v2/stats';

/** The fields we use out of a Roobet stats row. */
export interface RoobetRow {
  uid: string;
  username: string;
  wagered: number;
  weightedWagered?: number;
}

/**
 * The token, under its documented name or the shorter one it is also saved as.
 * Both spellings of the short name are read: names are case-sensitive on the
 * Linux hosts the site is deployed to, though not on Windows.
 */
export function roobetToken(): string | null {
  const { ROOBET_API_TOKEN, ROOBET_API, roobet_api } = process.env;
  return ROOBET_API_TOKEN?.trim() || ROOBET_API?.trim() || roobet_api?.trim() || null;
}

function affiliateIdFromToken(token: string): string {
  const payload = token.split('.')[1];
  if (!payload) throw new Error('ROOBET_API_TOKEN is not a JWT');
  const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!json.id) throw new Error('ROOBET_API_TOKEN has no id claim');
  return json.id as string;
}

/**
 * Every referred player's wager between two instants.
 *
 * Bounds go as full ISO timestamps: Roobet honours the time of day, so a
 * month counts from its opening instant to its closing one and no further.
 * One upstream call a minute however much traffic arrives;
 * Roobet itself only updates hourly.
 */
export async function fetchRoobetRows(start: Date, end: Date): Promise<RoobetRow[]> {
  const token = roobetToken();
  if (!token) throw new Error('ROOBET_API_TOKEN is not set');

  const url = new URL(ENDPOINT);
  url.searchParams.set('userId', affiliateIdFromToken(token));
  url.searchParams.set('startDate', start.toISOString());
  url.searchParams.set('endDate', end.toISOString());

  const res = await fetch(url, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
    next: { revalidate: 60 },
  });
  if (!res.ok) throw new Error(`Roobet responded ${res.status}: ${await res.text()}`);

  const rows = (await res.json()) as RoobetRow[];
  if (!Array.isArray(rows)) throw new Error('Roobet returned an unexpected payload');
  return rows;
}
