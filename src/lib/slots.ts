/**
 * The slot catalogue: about 9,400 titles in `public/slots.json` as
 * [{ name, provider, img }]. Stake's list comes first, in Stake's own order
 * (the most played first), each title with the picture Stake serves for it,
 * and without the games only Stake has: those of studios Roobet has nothing
 * from, unless the studio is one that sells to many casinos, and Stake's own
 * branded builds. After it come the titles only Roobet has (3 Oaks, Booming
 * and others): some with Roobet's artwork, the rest read off Roobet's sitemap,
 * which gives a studio and a title but no picture, so they are drawn with
 * their first letter. A title both lists have goes by the studio name Roobet
 * uses.
 *
 * It is a file in `public/`, not an import, because it is 1.4 MB: importing it
 * would put every title into the script of every page with a slot field.
 * Fetched, it is downloaded once, by whoever opens a picker, and then cached.
 *
 * A chosen slot's name, provider and picture are copied onto whatever it was
 * chosen for (a bracket player, a hunt bonus), so a finished battle keeps the
 * art it was played with and draws without loading the catalogue. The server
 * does that copying itself, from its own copy of the file (server/slots.ts):
 * a browser only ever sends a name.
 *
 * To refresh: replace `public/slots.json`, same shape. `img` is optional.
 */

export type Slot = { name: string; provider: string; img?: string };

export const SLOT_CATALOGUE_URL = '/slots.json';

/**
 * A title without case or punctuation, so "gonzos quest" finds "Gonzo's Quest",
 * and with "&" read as "and", so "hold and win" finds "Hold & Win".
 */
export function slotKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[‘’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* Keys are worked out once per catalogue, not once per keystroke. */
const keyCache = new WeakMap<Slot[], { name: string; provider: string }[]>();

function keysFor(catalogue: Slot[]) {
  let keys = keyCache.get(catalogue);
  if (!keys) {
    keys = catalogue.map((s) => ({ name: slotKey(s.name), provider: slotKey(s.provider) }));
    keyCache.set(catalogue, keys);
  }
  return keys;
}

/* Worked out once per catalogue, like the keys. */
const spreadCache = new WeakMap<Slot[], Slot[]>();

/**
 * What an empty field offers: a game from each studio in turn, the biggest
 * studio first. A studio's games are in the file most played first, so each
 * studio is offered by its best-known title, and the list is not forty games
 * from one studio, which reads as if the others were missing.
 */
function spread(catalogue: Slot[], limit: number): Slot[] {
  let list = spreadCache.get(catalogue);
  if (!list || list.length < Math.min(limit, catalogue.length)) {
    const byStudio = new Map<string, Slot[]>();
    for (const slot of catalogue) {
      const games = byStudio.get(slot.provider);
      if (games) games.push(slot);
      else byStudio.set(slot.provider, [slot]);
    }
    // Studios with pictures lead, so the list a field opens with is not a column of letters.
    const pictured = (games: Slot[]) => (games[0].img ? 1 : 0);
    const studios = [...byStudio.values()].sort((a, b) => pictured(b) - pictured(a) || b.length - a.length);
    list = [];
    for (let turn = 0; list.length < limit && turn < (studios[0]?.length ?? 0); turn++) {
      for (const games of studios) if (games[turn]) list.push(games[turn]);
    }
    spreadCache.set(catalogue, list);
  }
  return list.slice(0, limit);
}

/**
 * Matches for what was typed, best first: the exact title, then titles that
 * start with it, then titles or providers that contain it. Within a tier the
 * shorter title leads, which puts a game above its own variants (Sweet Bonanza
 * before Sweet Bonanza Super Scatter). The whole catalogue is scanned, so the
 * result never depends on the order of the file. With nothing typed, the list
 * is a game from each studio in turn.
 */
export function searchSlots(catalogue: Slot[], query: string, limit = 40): Slot[] {
  const q = slotKey(query);
  if (!q) return spread(catalogue, limit);

  const keys = keysFor(catalogue);
  const exact: Slot[] = [];
  const starts: Slot[] = [];
  const contains: Slot[] = [];
  for (let i = 0; i < catalogue.length; i++) {
    const name = keys[i].name;
    if (name === q) exact.push(catalogue[i]);
    else if (name.startsWith(q)) starts.push(catalogue[i]);
    else if (name.includes(q) || keys[i].provider.includes(q)) contains.push(catalogue[i]);
  }

  const byLength = (a: Slot, b: Slot) => a.name.length - b.name.length || a.name.localeCompare(b.name);
  starts.sort(byLength);
  contains.sort(byLength);
  return [...exact, ...starts, ...contains].slice(0, limit);
}

/* ------------------------------------------------------------ misspellings */

/**
 * How many letters apart two words are: one added, one dropped, one swapped
 * for another, or two neighbours the wrong way round each count as one.
 * Gives up early and answers `max + 1` once the words cannot be within `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      const same = a.charCodeAt(i - 1) === b.charCodeAt(j - 1);
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** The slips forgiven in a whole title, and in one word of it, by length. */
const titleSlips = (n: number) => (n < 4 ? 0 : n < 7 ? 1 : 2);
const wordSlips = (n: number) => (n < 4 ? 0 : n < 8 ? 1 : 2);

/**
 * How far a title is from a misspelt one, both as `slotKey` gives them: lower
 * is closer, null is not close at all. The whole title a few letters out
 * ("sweet bonnanza", "gatesofolympus") is closest; then the start of a longer
 * title ("gatse of olym"); then every typed word found in the title, each a
 * letter or two out ("bonnanza sweet", "wanted dead wilde").
 */
export function closeness(typed: string, title: string): number | null {
  const q = typed.replace(/ /g, '');
  const t = title.replace(/ /g, '');
  const slips = titleSlips(q.length);
  if (slips === 0) return null;

  const whole = editDistance(q, t, slips);
  if (whole <= slips) return whole;

  if (t.length > q.length) {
    let start = slips + 1;
    for (const cut of [q.length, q.length - 1, q.length + 1]) start = Math.min(start, editDistance(q, t.slice(0, cut), slips));
    if (start <= slips) return start + 0.5;
  }

  const words = title.split(' ');
  let total = 0;
  for (const w of typed.split(' ')) {
    const allowed = wordSlips(w.length);
    let best = allowed + 1;
    for (const x of words) {
      best = Math.min(best, x === w ? 0 : editDistance(w, x, allowed));
      if (best === 0) break;
    }
    if (best > allowed) return null;
    total += best;
  }
  return total + 1;
}

/**
 * The titles closest to a spelling that matched nothing, closest first. For a
 * field that found no game: "did you mean". Fewer than four letters are too
 * few to guess from.
 */
export function closestSlots(catalogue: Slot[], query: string, limit = 6): Slot[] {
  const q = slotKey(query);
  if (q.replace(/ /g, '').length < 4) return [];
  const keys = keysFor(catalogue);
  const near: { slot: Slot; far: number }[] = [];
  for (let i = 0; i < catalogue.length; i++) {
    const far = closeness(q, keys[i].name);
    if (far !== null) near.push({ slot: catalogue[i], far });
  }
  near.sort((a, b) => a.far - b.far || a.slot.name.length - b.slot.name.length || a.slot.name.localeCompare(b.slot.name));
  return near.slice(0, limit).map((n) => n.slot);
}

/* Browser only. The promise is kept, so two pickers opening together share one download. */
let pending: Promise<Slot[]> | null = null;

export function loadSlots(): Promise<Slot[]> {
  pending ??= fetch(SLOT_CATALOGUE_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`slots.json answered ${res.status}`);
      return res.json() as Promise<Slot[]>;
    })
    .then((rows) => (Array.isArray(rows) ? rows : []))
    .catch(() => {
      // Without the catalogue a picker is still a text field: try again next time.
      pending = null;
      return [];
    });
  return pending;
}
