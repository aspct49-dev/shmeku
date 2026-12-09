import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { closeness, slotKey, type Slot } from '@/lib/slots';

/**
 * The server's own copy of the slot catalogue (public/slots.json), by
 * title. Everything that stores a slot looks its name up here and takes the
 * provider and picture from this file, never from the request: a browser can
 * name a slot, but it cannot make the site show a picture of its choosing.
 * A title that is not in the catalogue is kept as typed, without a picture.
 */

export type SlotArt = { name: string; provider: string; image: string | null };
export type SlotIndex = Map<string, SlotArt>;

const cache = globalThis as typeof globalThis & { __shmekuSlots?: Promise<SlotIndex> };

const httpsOnly = (raw: unknown): string | null => {
  if (typeof raw !== 'string' || raw.length > 600) return null;
  return URL.parse(raw)?.protocol === 'https:' ? raw : null;
};

export function slotIndex(): Promise<SlotIndex> {
  cache.__shmekuSlots ??= readFile(path.join(process.cwd(), 'public', 'slots.json'), 'utf8')
    .then((raw) => {
      const index: SlotIndex = new Map();
      for (const s of JSON.parse(raw) as Slot[]) {
        if (!s || typeof s.name !== 'string' || !s.name) continue;
        const key = slotKey(s.name);
        if (!index.has(key)) index.set(key, { name: s.name, provider: typeof s.provider === 'string' ? s.provider : '', image: httpsOnly(s.img) });
      }
      return index;
    })
    .catch((err) => {
      // Slots still save as typed; they just have no pictures until the file is back.
      console.error('[slots] could not read public/slots.json', err);
      cache.__shmekuSlots = undefined;
      return new Map();
    });
  return cache.__shmekuSlots;
}

export const slotIn = (index: SlotIndex, name: string): SlotArt | null => (name ? (index.get(slotKey(name)) ?? null) : null);

/**
 * The slot someone meant when they typed it in chat, where nobody has a list
 * to pick from: the exact title, else the shortest title that starts with what
 * was typed, else the shortest that contains it, else the shortest that has
 * every typed word, else the one the fewest letters away from a misspelling
 * ("sweet bonnanza", "gatse of olympus"). Fewer than three characters only
 * ever match exactly, and a spelling too far from every title matches nothing.
 */
export function matchSlot(index: SlotIndex, typed: string): SlotArt | null {
  const q = slotKey(typed);
  if (!q) return null;
  const exact = index.get(q);
  if (exact || q.length < 3) return exact ?? null;

  const words = q.split(' ');
  // Lower is better: [tier, title length].
  let best: SlotArt | null = null;
  let bestRank = [3, 0];
  for (const [key, slot] of index) {
    // A typed word counts when a word of the title starts with it: "ded" is not in "reloaded".
    const tier = key.startsWith(q) ? 0 : key.includes(q) ? 1 : words.length > 1 && words.every((w) => ` ${key}`.includes(` ${w}`)) ? 2 : 3;
    if (tier === 3) continue;
    if (tier < bestRank[0] || (tier === bestRank[0] && key.length < bestRank[1])) {
      best = slot;
      bestRank = [tier, key.length];
    }
  }
  if (best) return best;

  // Nothing holds what was typed, so it is probably misspelt: the title the fewest letters away.
  let far = Infinity;
  for (const [key, slot] of index) {
    const d = closeness(q, key);
    if (d === null || d > far || (d === far && key.length >= bestRank[1])) continue;
    best = slot;
    far = d;
    bestRank = [3, key.length];
  }
  return best;
}
