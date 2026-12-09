import 'server-only';

import { after } from 'next/server';

import type { Bingo } from '@/lib/bingo';
import type { Faces } from '@/lib/faces';
import type { ProviderBattle } from '@/lib/provider';
import type { Battle, Hunt, SlotCall } from '@/lib/types';
import { onChat, parseCommand } from './chatbus';
import { appToken } from './kick/chat';
import { background } from './runtime';
import { read, storeKind, update } from './store';

/**
 * Kick profile pictures for the names the site shows.
 *
 *   facesFor(people)        the pictures for these names, for a page to draw
 *   noteFace(name, url)     a picture the site was just told (a Kick login)
 *
 * A picture reaches the site three ways:
 *
 *   1. Logging in with Kick: Kick says the picture with the name.
 *   2. Chat, by Kick's webhook: every message carries its sender's picture.
 *      It is kept for anyone the site already shows, and for anyone typing a
 *      command, which is how a viewer gets onto a page in the first place.
 *   3. Asking Kick. A name on a page with no picture on file is looked up with
 *      the Kick app's own token: the user id from the record if it has one,
 *      else the channel of that name, then the user's picture. This is done
 *      after the page has been sent, so the picture is there on the next visit
 *      and a slow answer from Kick never holds a page up.
 *
 * Table `faces`: { '@name': { u, at } }, name lower-cased (the @ keeps a
 * username from ever colliding with an object's own keys). `u` is the picture's
 * https address, or '' when Kick has none for that name, so that it is not
 * asked again every time the page is drawn. Only names that have been shown or
 * have typed a command are in it, and the oldest go first past KEEP.
 *
 * Nothing but the picture's address is kept: the lookup's other fields are
 * dropped where they are read.
 */

const TABLE = 'faces';
const API = 'https://api.kick.com/public/v1';
const UA = 'Mozilla/5.0';
const KEEP = 3000;
/** Kick takes this many slugs or ids in one request. */
const BATCH = 50;
const DAY_MS = 24 * 60 * 60_000;
/** A picture on file is checked again after this long; a name Kick had nothing for, after a day. */
const FOUND_MS = 3 * DAY_MS;
const MISSING_MS = DAY_MS;
/** Another copy of the site may have written since: the table is trusted for this long (a database only). */
const MEMO_MS = 15_000;
/** A name this copy has asked Kick about is not asked about again for this long. */
const ASK_GAP_MS = 5 * 60_000;

type Entry = { u: string; at: number };
type Table = Record<string, Entry>;

/** Someone a page shows: the name, and what their record already says about them. */
export type Person = { name: string; userId?: string | null; avatar?: string | null };

type Wanted = Map<string, { name: string; id: string | null }>;

type Runtime = { memo: { table: Table; at: number } | null; asked: Map<string, number> };
// On globalThis so pages and API routes, which Next bundles separately, share it.
const holder = globalThis as typeof globalThis & { __shmekuFaces?: Runtime };
const rt = (holder.__shmekuFaces ??= { memo: null, asked: new Map() });

const keyOf = (name: string) => `@${name.trim().toLowerCase()}`;
/** What a Kick username can look like. A name typed by hand ("Player 1") is not looked up. */
const KICK_NAME = /^[a-z0-9_]{2,40}$/i;
const say = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * A picture's address, if it is one the site will show: https, and no longer
 * than an address is. The mascot Kick gives an account that has never chosen a
 * picture counts: it is what chat shows beside that viewer too.
 */
function picture(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('https://') || raw.length > 400) return null;
  try {
    return new URL(raw).toString();
  } catch {
    return null;
  }
}

async function load(): Promise<Table> {
  if (storeKind() === 'database' && rt.memo && Date.now() - rt.memo.at < MEMO_MS) return rt.memo.table;
  const table = await read<Table>(TABLE, {});
  rt.memo = { table, at: Date.now() };
  return table;
}

async function save(found: Map<string, string>): Promise<void> {
  if (found.size === 0) return;
  const now = Date.now();
  const table = await update<Table>(
    TABLE,
    (all) => {
      for (const [key, u] of found) all[key] = { u, at: now };
      const keys = Object.keys(all);
      if (keys.length > KEEP) {
        for (const key of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - KEEP)) delete all[key];
      }
      return all;
    },
    {},
  );
  rt.memo = { table, at: now };
}

/** Keep a picture the site was just told. Does nothing if it is the one on file. */
export async function noteFace(name: string, url: unknown): Promise<void> {
  const u = picture(url);
  if (!u || !name.trim()) return;
  const known = (await load())[keyOf(name)];
  if (known?.u === u && Date.now() - known.at < DAY_MS) return;
  await save(new Map([[keyOf(name), u]]));
}

/* ----------------------------------------------------------------- asking */

/**
 * Ask Kick for the pictures of `wanted`, and write them down with `learned`
 * (pictures the records already had). A name Kick does not know is written
 * down as having none; if Kick cannot be asked at all, nothing is said about
 * the names and they are asked about again later.
 */
async function lookUp(wanted: Wanted, learned: Map<string, string>): Promise<void> {
  const found = new Map(learned);
  try {
    const token = wanted.size > 0 ? await appToken() : null;
    if (token) {
      const get = async (path: string): Promise<Record<string, unknown>[]> => {
        const res = await fetch(`${API}${path}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': UA },
          cache: 'no-store',
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`api.kick.com answered ${res.status}`);
        const body = (await res.json()) as { data?: unknown };
        return Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
      };

      // Whose picture each user id is. A record's own id is believed; one found by name is checked against the name.
      const owner = new Map<string, string>();
      // A channel's address is its owner's name in small letters; Kick has written an underscore both ways.
      const bySlug = new Map<string, string>();
      for (const [key, w] of wanted) {
        if (w.id) {
          owner.set(w.id, key);
          continue;
        }
        const slug = w.name.toLowerCase();
        bySlug.set(slug, key);
        if (slug.includes('_')) bySlug.set(slug.replace(/_/g, '-'), key);
      }

      const slugs = [...bySlug.keys()];
      for (let i = 0; i < slugs.length; i += BATCH) {
        const channels = await get(`/channels?${slugs.slice(i, i + BATCH).map((s) => `slug=${encodeURIComponent(s)}`).join('&')}`);
        for (const c of channels) {
          const key = bySlug.get(String(c.slug ?? '').toLowerCase());
          if (key && c.broadcaster_user_id && !owner.has(String(c.broadcaster_user_id))) owner.set(String(c.broadcaster_user_id), key);
        }
      }

      const ids = [...owner.keys()];
      for (let i = 0; i < ids.length; i += BATCH) {
        const users = await get(`/users?${ids.slice(i, i + BATCH).map((id) => `id=${encodeURIComponent(id)}`).join('&')}`);
        for (const user of users) {
          const key = owner.get(String(user.user_id ?? ''));
          const w = key ? wanted.get(key) : undefined;
          if (!key || !w) continue;
          if (!w.id && String(user.name ?? '').toLowerCase() !== w.name.toLowerCase()) continue;
          found.set(key, picture(user.profile_picture) ?? '');
        }
      }
      for (const key of wanted.keys()) if (!found.has(key)) found.set(key, '');
    }
  } catch (err) {
    console.error('[faces] could not ask Kick for profile pictures:', say(err));
  }
  await save(found);
}

/** Do this once the page has been sent: on a serverless host that is what keeps the function alive for it. */
function afterwards(work: () => Promise<void>) {
  const run = () => work().catch((err) => console.error('[faces] could not keep the profile pictures:', say(err)));
  try {
    after(run);
  } catch {
    // Not drawing a page (a chat message, say): beside whatever is being answered.
    background(run());
  }
}

/**
 * The pictures for the people a page shows, by lower-cased name. Names with
 * none on file are asked about once the page has been sent. A page is never
 * failed by this: if the pictures cannot be read it is drawn with letters.
 */
export async function facesFor(people: Iterable<Person | string | null | undefined>, records: Iterable<Person> = []): Promise<Faces> {
  const faces: Faces = {};
  let table: Table = {};
  try {
    table = await load();
  } catch (err) {
    console.error('[faces] could not read the profile pictures:', say(err));
    return faces;
  }

  // What the records say about each name: a picture and a Kick user id, wherever one of them has it.
  const said = new Map<string, { userId: string | null; avatar: string | null }>();
  const hear = (p: Person) => {
    const key = keyOf(p.name ?? '');
    const s = said.get(key) ?? { userId: null, avatar: null };
    s.userId ??= p.userId ?? null;
    s.avatar ??= picture(p.avatar);
    said.set(key, s);
  };
  for (const r of records) hear(r);

  const now = Date.now();
  const wanted: Wanted = new Map();
  const learned = new Map<string, string>();
  for (const p of people) {
    if (!p) continue;
    const given: Person = typeof p === 'string' ? { name: p } : p;
    const name = (given.name ?? '').trim();
    if (!name) continue;
    hear(given);
    const lower = name.toLowerCase();
    const key = `@${lower}`;
    const person = { name, ...said.get(key) };
    const known = table[key];
    const own = person.avatar ?? null;
    // What Kick said last wins; the record's own picture is from the day it was made.
    const u = known?.u || own;
    if (u && !faces[lower]) faces[lower] = u;

    if (!known && own) {
      learned.set(key, own);
      continue;
    }
    const stale = !known || now - known.at > (known.u ? FOUND_MS : MISSING_MS);
    if (!stale || !KICK_NAME.test(name) || learned.has(key)) continue;
    const id = /^kick-(\d+)$/.exec(person.userId ?? '')?.[1] ?? null;
    const queued = wanted.get(key);
    if (queued) queued.id ??= id;
    else if (wanted.size < BATCH && now - (rt.asked.get(key) ?? 0) > ASK_GAP_MS) wanted.set(key, { name, id });
  }

  if (wanted.size > 0 || learned.size > 0) {
    if (rt.asked.size > 5000) rt.asked.clear();
    for (const key of wanted.keys()) rt.asked.set(key, now);
    afterwards(() => lookUp(wanted, learned));
  }
  return faces;
}

/**
 * Everyone named in these tables, with what their records say about them. Not
 * who a page shows (that is the page's to say): what `facesFor` may use to find
 * a picture for a name that appears somewhere with nothing but the name, such
 * as a bracket player, who was an entrant first.
 */
export function peopleIn(tables: { hunts?: Hunt[]; battles?: Battle[]; bingos?: Bingo[]; calls?: SlotCall[]; providers?: ProviderBattle[] }): Person[] {
  const out: Person[] = [];
  for (const h of tables.hunts ?? []) {
    out.push(...h.guesses);
    if (h.winner) out.push(h.winner);
  }
  for (const b of tables.battles ?? []) out.push(...b.entrants);
  for (const b of tables.bingos ?? []) {
    out.push(...b.pool);
    for (const s of b.squares) if (s.player) out.push(s.player);
  }
  out.push(...(tables.calls ?? []));
  for (const b of tables.providers ?? []) {
    out.push(...b.pool);
    for (const r of b.rounds) for (const t of r.teams) out.push(...t.members);
  }
  return out;
}

/* ------------------------------------------------------------------- chat */

onChat('faces', async (msg) => {
  const u = picture(msg.avatar);
  const name = msg.username.trim();
  if (!u || !name || name.length > 40) return;
  const key = keyOf(name);
  const known = (await load())[key];
  // Someone the site has not shown is only noted when they type a command.
  if (known ? known.u === u && Date.now() - known.at < DAY_MS : !parseCommand(msg.text)) return;
  await save(new Map([[key, u]]));
});
