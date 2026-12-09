import 'server-only';

import { randomInt } from 'node:crypto';

import { buildBracket, championOf, decideMatch, isBracketSize, matchReady, playableMatches, resetMatch, seedsOf, settle } from '@/lib/bracket';
import type { Battle, Entrant, Fighter, Match } from '@/lib/types';
import { logActivity } from './activity';
import { onChat, parseCommand } from './chatbus';
import { InputError, json, needPost, newId, nowSeconds, signedIn, text, type Handler } from './http';
import { sendChat } from './kick/bot';
import { matchSlot, slotIn, slotIndex, type SlotIndex } from './slots';
import { read, update } from './store';

/**
 * Slot battles: knockout brackets of 4, 8, 16 or 32, each player on a slot.
 * The admin runs one from the bracket itself: players and slots typed into the
 * first round (or drawn from the viewers who entered on the site), both
 * multipliers entered per match, and the higher one goes through.
 *
 *   POST /api/battles/<id>/enter              { slot }   signed in, while open
 *   POST /api/battles/<id>/leave
 *   in chat: !join sweet bonanza              the same, for the battle taking entries
 *   GET  /api/admin/battles                   every battle, drafts too
 *   POST /api/admin/battles                   { name, prize, size }  → a draft
 *   POST /api/admin/battles/<id>              { name?, prize?, edits?, matches?, status?: 'draft' | 'open' | 'live' }
 *                                             edits: [{ id, player1?, player2?, mult1?, mult2?, winner? }], only what changed;
 *                                             matches: the whole bracket instead
 *   POST /api/admin/battles/<id>/draw         fill the first round at random from the entries
 *   POST /api/admin/battles/<id>/roll         chance picks which waiting match is played next
 *   POST /api/admin/battles/<id>/entrants     { remove: name }
 *   POST /api/admin/battles/<id>/decide       { matchId, mult1?, mult2? }
 *   POST /api/admin/battles/<id>/reset        { matchId }  undo, unwinding later rounds
 *   POST /api/admin/battles/<id>/delete
 *
 * status: draft (hidden) → open (on the site, taking entries) → live (the
 * bracket is up) → complete (the final has a winner; undoing the final makes
 * it live again). Every save is rebuilt onto the bracket's skeleton for its
 * size and settled, and every slot's provider and picture come from the
 * server's catalogue, so a bracket is consistent whatever the browser sends.
 *
 * The streamer and a mod may both have the bracket open, so the admin page
 * sends `edits`: the fields it changed and nothing else. They are laid over
 * the stored bracket, which keeps whatever the other person has entered.
 */

const TABLE = 'battles';
const MAX_ENTRANTS = 500;

export const allBattles = () => read<Battle[]>(TABLE, []);
export const publicBattles = async () => (await allBattles()).filter((b) => b.status !== 'draft');

const hasResults = (matches: Match[]) => matches.some((m) => m.winner);

/** Complete follows the final; a draft or an open battle stays what it is. */
function withStatus(b: Battle): Battle {
  if (b.status !== 'live' && b.status !== 'complete') return { ...b, completedAt: null };
  const done = championOf(b.matches) !== null;
  return { ...b, status: done ? 'complete' : 'live', completedAt: done ? (b.completedAt ?? nowSeconds()) : null };
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const clip = (raw: unknown, max: number) => (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A player on a slot, with the slot's provider and picture from the catalogue. */
function fighter(name: string, slot: string, slots: SlotIndex): Fighter {
  const art = slotIn(slots, slot);
  const out: Fighter = { name, slot: art?.name ?? slot };
  if (art?.provider) out.provider = art.provider;
  if (art?.image) out.image = art.image;
  return out;
}

function fighterFrom(raw: unknown, slots: SlotIndex): Fighter {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return fighter(clip(r.name, 40), clip(r.slot, 60), slots);
}

function multiplier(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? Math.round(n * 100) / 100 : null;
}

/** The browser's bracket rebuilt onto the skeleton for this size, then settled. */
function cleanBracket(size: number, input: unknown, slots: SlotIndex): Match[] {
  if (!Array.isArray(input)) throw new InputError('Send the whole bracket.');
  const byId = new Map<string, Record<string, unknown>>();
  for (const e of input) if (e && typeof e === 'object' && typeof e.id === 'string') byId.set(e.id, e);
  return settle(
    buildBracket(size).map((base) => {
      const raw = byId.get(base.id);
      if (!raw) throw new InputError('That bracket does not match this battle.');
      return {
        ...base,
        player1: fighterFrom(raw.player1, slots),
        player2: fighterFrom(raw.player2, slots),
        mult1: multiplier(raw.mult1),
        mult2: multiplier(raw.mult2),
        winner: winnerFrom(raw.winner),
      };
    }),
  );
}

const winnerFrom = (raw: unknown): Match['winner'] => (raw === 'p1' || raw === 'p2' ? raw : null);

/** The fields a browser changed, laid over the stored bracket and settled. Whatever it did not name stays as stored. */
function applyEdits(stored: Match[], input: unknown, slots: SlotIndex): Match[] {
  if (!Array.isArray(input)) throw new InputError('Send the changes as a list.');
  const byId = new Map(stored.map((m) => [m.id, { ...m }]));
  for (const raw of input.slice(0, 64) as unknown[]) {
    const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const m = typeof e.id === 'string' ? byId.get(e.id) : undefined;
    if (!m) throw new InputError('That bracket does not match this battle.');
    if ('player1' in e) m.player1 = fighterFrom(e.player1, slots);
    if ('player2' in e) m.player2 = fighterFrom(e.player2, slots);
    if ('mult1' in e) m.mult1 = multiplier(e.mult1);
    if ('mult2' in e) m.mult2 = multiplier(e.mult2);
    if ('winner' in e) m.winner = winnerFrom(e.winner);
  }
  return settle(stored.map((m) => byId.get(m.id) as Match));
}

/**
 * After any change: a roll stands only while the match it chose can still be
 * played, and a match that has just got its winner is noted with the time, so
 * the stream widget can show the result before it moves on.
 */
function noted(before: Battle, next: Battle): Battle {
  const rolled = next.matches.some((m) => m.id === next.upNext && !m.winner && matchReady(m));
  const had = new Set(before.matches.filter((m) => m.winner).map((m) => m.id));
  // Several at once (a whole bracket saved): the one furthest on.
  const fresh = next.matches.filter((m) => m.winner && !had.has(m.id)).sort((a, b) => b.round - a.round)[0];
  const kept = next.decided && next.matches.some((m) => m.id === next.decided?.matchId && m.winner) ? next.decided : null;
  return { ...next, upNext: rolled ? next.upNext : null, decided: fresh ? { matchId: fresh.id, at: Date.now() } : kept };
}

/** Change one battle and write it back; `fn` returns null to delete it. */
async function change(id: string, fn: (battle: Battle) => Battle | null): Promise<{ battle: Battle; before: Battle; battles: Battle[] }> {
  let touched: Battle | null = null;
  let was: Battle | null = null;
  const battles = await update<Battle[]>(
    TABLE,
    (list) => {
      const i = list.findIndex((b) => b.id === id);
      if (i < 0) throw new InputError('That battle no longer exists.', 404);
      was = list[i];
      const next = fn(list[i]);
      touched = next ? noted(list[i], next) : list[i];
      if (!next) return list.filter((_, j) => j !== i);
      list[i] = touched;
      return list;
    },
    [],
  );
  return { battle: touched as unknown as Battle, before: was as unknown as Battle, battles };
}

type Viewer = { userId: string; name: string; avatar: string | null };

/** The same person by Kick id or by Kick name, so chat and the site cannot enter someone twice. */
const isEntry = (e: Entrant, who: Viewer) => e.userId === who.userId || e.name.toLowerCase() === who.name.toLowerCase();

/**
 * Enter an open battle with a slot (`picked`), or drop out of it (null).
 * Entering again changes the slot and keeps the place in the list.
 */
function enter(b: Battle, who: Viewer, picked: Fighter | null): Battle {
  if (b.status !== 'open') throw new InputError('Entries are closed for this battle.', 409);
  const mine = b.entrants.find((e) => isEntry(e, who));
  if (!picked) return { ...b, entrants: b.entrants.filter((e) => e !== mine) };
  if (!mine && b.entrants.length >= MAX_ENTRANTS) throw new InputError('This battle is full.', 409);
  const entry: Entrant = {
    userId: who.userId,
    name: who.name,
    avatar: who.avatar ?? mine?.avatar ?? null,
    slot: picked.slot,
    provider: picked.provider ?? '',
    image: picked.image ?? null,
    at: mine?.at ?? Date.now(),
  };
  return { ...b, entrants: mine ? b.entrants.map((e) => (e === mine ? entry : e)) : [...b.entrants, entry] };
}

// "!join sweet bonanza" enters the battle that is taking entries, with the
// closest Roobet title to what was typed. A miss is ignored without a word.
onChat('battle-join', async (msg) => {
  const cmd = parseCommand(msg.text);
  if (!cmd || cmd.command !== 'join' || cmd.rest.length < 2) return;
  const open = (await allBattles()).find((b) => b.status === 'open');
  if (!open) return;
  const slots = await slotIndex();
  const typed = cmd.rest.slice(0, 60);
  const who = { userId: `kick-${msg.kickId}`, name: msg.username.slice(0, 40), avatar: msg.avatar ?? null };
  try {
    await change(open.id, (b) => enter(b, who, fighter(who.name, matchSlot(slots, typed)?.name ?? typed, slots)));
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
  }
});

export const handleBattles: Handler = async (ctx) => {
  const { path, method, body } = ctx;

  let m = /^\/api\/battles\/([\w-]+)\/(enter|leave)$/.exec(path);
  if (m) {
    needPost(ctx);
    const user = signedIn(ctx);
    const [, id, action] = m;
    const who = { userId: user.id, name: user.kick.username, avatar: user.kick.avatar };
    let picked: Fighter | null = null;
    if (action === 'enter') {
      // The closest Roobet title, as in chat: a slot typed a letter out still gets its picture.
      const slots = await slotIndex();
      const typed = text(body.slot, 'The slot you want played', 60);
      picked = fighter(who.name, matchSlot(slots, typed)?.name ?? typed, slots);
    }
    await change(id, (b) => enter(b, who, picked));
    return json(200, { ok: true });
  }

  if (path === '/api/admin/battles') {
    if (method === 'GET') return json(200, { battles: await allBattles() });
    needPost(ctx);
    const size = Number(body.size);
    if (!isBracketSize(size)) throw new InputError('Pick 4, 8, 16 or 32 players.');
    const battle: Battle = {
      id: newId(),
      number: 0,
      name: text(body.name, 'Name', 60),
      prize: text(body.prize, 'Prize', 40, false),
      size,
      status: 'draft',
      entrants: [],
      matches: buildBracket(size),
      createdAt: nowSeconds(),
      completedAt: null,
    };
    const battles = await update<Battle[]>(
      TABLE,
      (list) => {
        battle.number = list.reduce((top, b) => Math.max(top, b.number), 0) + 1;
        return [battle, ...list];
      },
      [],
    );
    logActivity(ctx.actor, `Created the battle "${battle.name}"`);
    return json(200, { battle: battles[0], battles });
  }

  m = /^\/api\/admin\/battles\/([\w-]+)(?:\/(draw|roll|entrants|decide|reset|delete))?$/.exec(path);
  if (!m) return null;
  needPost(ctx);
  const [, id, action] = m;
  const slots = await slotIndex();

  const result = await change(id, (b) => {
    if (action === 'delete') return null;

    if (!action) {
      const next = { ...b };
      if ('name' in body) next.name = text(body.name, 'Name', 60);
      if ('prize' in body) next.prize = text(body.prize, 'Prize', 40, false);
      if ('matches' in body) next.matches = cleanBracket(b.size, body.matches, slots);
      if ('edits' in body) next.matches = applyEdits(next.matches, body.edits, slots);
      if ('status' in body) {
        if (body.status !== 'draft' && body.status !== 'open' && body.status !== 'live') throw new InputError('Set the battle to draft, open or live.');
        if (body.status === 'open' && hasResults(next.matches)) throw new InputError('Undo the results before reopening entries.');
        if (body.status === 'live' && seedsOf(next.matches).filter((p) => p.name).length < 2)
          throw new InputError('Put at least two players in the bracket before publishing it.');
        next.status = body.status;
      }
      return withStatus(next);
    }

    if (action === 'entrants') {
      if (typeof body.remove !== 'string') throw new InputError('Name the entry to remove.');
      const gone = body.remove.toLowerCase();
      return { ...b, entrants: b.entrants.filter((e) => e.name.toLowerCase() !== gone) };
    }

    if (action === 'draw') {
      if (hasResults(b.matches)) throw new InputError('Undo the results before drawing again.');
      if (b.entrants.length < 2) throw new InputError('At least two entries are needed to draw a bracket.');
      const drawn = shuffled(b.entrants).slice(0, b.size);
      return withStatus({ ...b, matches: buildBracket(b.size, drawn.map((e) => fighter(e.name, e.slot, slots))) });
    }

    if (action === 'roll') {
      const ready = playableMatches(b.matches);
      if (ready.length === 0) throw new InputError('No match is waiting to be played. A match needs both its players first.');
      // Rolling again moves on from the match the last roll chose, when there is another to move to.
      const others = ready.filter((x) => x.id !== b.upNext);
      const from = others.length ? others : ready;
      return { ...b, upNext: from[randomInt(from.length)].id };
    }

    // decide | reset
    let match = b.matches.find((x) => x.id === body.matchId);
    if (!match) throw new InputError('No such match.');
    if (action === 'reset') return withStatus({ ...b, matches: resetMatch(b.matches, match.id) });
    if (match.winner) throw new InputError('That match is already decided. Undo it first.');
    // The multipliers can come with the decision.
    match = {
      ...match,
      mult1: 'mult1' in body ? multiplier(body.mult1) : match.mult1,
      mult2: 'mult2' in body ? multiplier(body.mult2) : match.mult2,
    };
    if (!match.player1.name || !match.player2.name) throw new InputError('Both players are needed first.');
    if (match.mult1 === null || match.mult2 === null) throw new InputError('Enter both multipliers first.');
    const scored = match;
    return withStatus({ ...b, matches: decideMatch(b.matches.map((x) => (x.id === scored.id ? scored : x)), scored.id) });
  });

  const { battle, before } = result;
  if (action === 'delete') logActivity(ctx.actor, `Deleted the battle "${battle.name}"`);
  else if (action === 'draw') logActivity(ctx.actor, `Drew the bracket for "${battle.name}" from ${battle.entrants.length} entries`);
  else if (action === 'roll') {
    const chosen = battle.matches.find((x) => x.id === battle.upNext);
    if (chosen && battle.status === 'live') sendChat(`The roll picks the next match in ${battle.name}: ${chosen.player1.name} against ${chosen.player2.name}.`);
  } else if (battle.status !== before.status) {
    if (battle.status === 'complete') {
      const champion = championOf(battle.matches);
      logActivity(ctx.actor, `"${battle.name}" finished: ${champion?.name} won`);
      sendChat(`${champion?.name} wins ${battle.name}${champion?.slot ? ` on ${champion.slot}` : ''}!${battle.prize ? ` Prize: ${battle.prize}.` : ''}`);
    } else if (before.status !== 'complete') {
      logActivity(ctx.actor, `Set the battle "${battle.name}" to ${battle.status}`);
      if (battle.status === 'open') sendChat(`Entries are open for ${battle.name}! Type !join and the slot you want to play, like !join Sweet Bonanza.`);
      else if (battle.status === 'live' && before.status === 'open') sendChat(`Entries are closed for ${battle.name}. The bracket is up!`);
    }
  }
  return json(200, action === 'delete' ? { battles: result.battles } : { battle, battles: result.battles });
};
