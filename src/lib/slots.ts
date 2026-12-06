/**
 * The Roobet slot catalogue: 3,746 titles with the artwork Roobet serves for
 * each, in `public/slots.json` as [{ name, provider, img }].
 *
 * It is a file in `public/`, not an import, because it is 600 KB: importing it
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

/** A title without case or punctuation, so "gonzos quest" finds "Gonzo's Quest". */
export function slotKey(s: string): string {
  return s
    .toLowerCase()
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

/**
 * Matches for what was typed, best first: the exact title, then titles that
 * start with it, then titles or providers that contain it. Within a tier the
 * shorter title leads, which puts a game above its own variants (Sweet Bonanza
 * before Sweet Bonanza Super Scatter). The whole catalogue is scanned, so the
 * result never depends on the order of the file.
 */
export function searchSlots(catalogue: Slot[], query: string, limit = 40): Slot[] {
  const q = slotKey(query);
  if (!q) return catalogue.slice(0, limit);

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
