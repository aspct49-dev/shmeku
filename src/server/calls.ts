import 'server-only';

import { randomInt } from 'node:crypto';

import { formatMult } from '@/lib/bracket';
import { formatMoney } from '@/lib/format';
import type { SlotCall, SlotCalls } from '@/lib/types';
import { logActivity } from './activity';
import { onChat, parseCommand } from './chatbus';
import { amount, InputError, json, needPost, newId, signedIn, text, type Handler } from './http';
import { sendChat } from './kick/bot';
import { matchSlot, slotIndex } from './slots';
import { read, update } from './store';

/**
 * Slot calls: viewers ask for a slot and the streamer works through the queue.
 *
 *   in chat   !call sweet bonanza        while calls are open
 *   on site   POST /api/calls            { slot }   signed in, while open
 *             POST /api/calls/cancel     take your waiting call back
 *
 * One waiting call per viewer: calling again changes it and keeps the place.
 * What was typed is matched to the slot catalogue (the exact title, else the
 * closest); a title that is not there is kept as typed and marked.
 *
 *   GET  /api/admin/calls
 *   POST /api/admin/calls/settings       { open?, announce? }
 *   POST /api/admin/calls/add            { name, slot }
 *   POST /api/admin/calls/next           finish what is playing, play the next in line
 *   POST /api/admin/calls/random         finish what is playing, play one of the queue picked by chance
 *   POST /api/admin/calls/clear          { all? }   the finished ones, or everything
 *   POST /api/admin/calls/<id>/play      play this one now
 *   POST /api/admin/calls/<id>/result    { bet?, win? }   mark it played
 *   POST /api/admin/calls/<id>/skip | reopen | delete
 *
 * Stored in `slotCalls`, oldest first. With `announce` on and a bot account
 * connected, the bot says in chat when calls open and close, confirms each
 * call, and reports what is playing and what it paid.
 */

const TABLE = 'slotCalls';
const EMPTY: SlotCalls = { open: false, announce: true, calls: [] };
const MAX_WAITING = 200;
const KEEP = 500;

export const allCalls = () => read<SlotCalls>(TABLE, EMPTY);

type Caller = { userId: string | null; name: string; avatar?: string | null };

const sameCaller = (c: SlotCall, who: Caller) => (who.userId !== null && c.userId === who.userId) || c.name.toLowerCase() === who.name.toLowerCase();
const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });

/** Finished calls are dropped, oldest first, once the table holds more than it should. */
function trimmed(calls: SlotCall[]): SlotCall[] {
  let over = calls.length - KEEP;
  if (over <= 0) return calls;
  return calls.filter((c) => !((c.status === 'done' || c.status === 'skipped') && over-- > 0));
}

/**
 * Put a call in the queue, or change the caller's waiting one.
 * `force` is an admin adding it: allowed while closed, and as many as they like.
 */
export async function placeCall(who: Caller, typed: string, force = false): Promise<{ call: SlotCall; place: number; changed: boolean }> {
  const wanted = text(typed, 'The slot', 60);
  if (wanted.length < 2) throw new InputError('Name the slot you want played.');
  const found = matchSlot(await slotIndex(), wanted);
  const slot = { slot: found?.name ?? wanted, provider: found?.provider ?? '', image: found?.image ?? null, matched: Boolean(found) };

  let call: SlotCall | null = null;
  let changed = false;
  const state = await update<SlotCalls>(
    TABLE,
    (s) => {
      if (!s.open && !force) throw new InputError('Slot calls are closed right now.', 409);
      const mine = force ? undefined : s.calls.find((c) => c.status === 'waiting' && sameCaller(c, who));
      if (mine) {
        changed = true;
        call = { ...mine, ...slot, userId: who.userId ?? mine.userId, name: who.name, avatar: who.avatar ?? mine.avatar ?? null };
        return { ...s, calls: s.calls.map((c) => (c.id === mine.id ? (call as SlotCall) : c)) };
      }
      if (s.calls.filter((c) => c.status === 'waiting').length >= MAX_WAITING) throw new InputError('The queue is full. Try again once a few have been played.', 409);
      call = { id: newId(), userId: who.userId, name: who.name, avatar: who.avatar ?? null, ...slot, at: Date.now(), status: 'waiting', bet: null, win: null, doneAt: null };
      return { ...s, calls: trimmed([...s.calls, call]) };
    },
    EMPTY,
  );
  const placed = call as unknown as SlotCall;
  const place = state.calls.filter((c) => c.status === 'waiting').findIndex((c) => c.id === placed.id) + 1;
  return { call: placed, place, changed };
}

/* ------------------------------------------------------------------- chat */

onChat('calls', async (msg) => {
  const cmd = parseCommand(msg.text);
  if (!cmd || cmd.command !== 'call') return;
  const state = await allCalls();
  // Closed, or nothing after the command: stay quiet, chat is busy enough.
  if (!state.open || !cmd.rest) return;
  try {
    const { call, place, changed } = await placeCall({ userId: `kick-${msg.kickId}`, name: msg.username.slice(0, 40), avatar: msg.avatar ?? null }, cmd.rest.slice(0, 60));
    if (state.announce) {
      const aside = call.matched ? '' : ' (not in the Roobet list, kept as typed)';
      sendChat(`@${call.name} ${changed ? 'changed their call to' : 'called'} ${call.slot}${aside}, #${place} in the queue.`);
    }
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
    if (state.announce) sendChat(`@${msg.username} ${err.message}`);
  }
});

/* --------------------------------------------------------------- handlers */

export const handleCalls: Handler = async (ctx) => {
  const { path, method, body } = ctx;

  if (path === '/api/calls' || path === '/api/calls/cancel') {
    needPost(ctx);
    const user = signedIn(ctx);
    const who = { userId: user.id, name: user.kick.username, avatar: user.kick.avatar };
    if (path === '/api/calls') {
      const { call, place } = await placeCall(who, String(body.slot ?? ''));
      return json(200, { call, place });
    }
    await update<SlotCalls>(TABLE, (s) => ({ ...s, calls: s.calls.filter((c) => !(c.status === 'waiting' && sameCaller(c, who))) }), EMPTY);
    return json(200, { ok: true });
  }

  if (!path.startsWith('/api/admin/calls')) return null;
  if (path === '/api/admin/calls' && method === 'GET') return json(200, await allCalls());
  needPost(ctx);
  const route = path.slice('/api/admin/calls/'.length);

  if (route === 'add') {
    await placeCall({ userId: null, name: text(body.name, 'Who it is for', 40) }, String(body.slot ?? ''), true);
    return json(200, await allCalls());
  }

  /** What to say in chat once the change is saved. */
  let line = '';
  const finish = (c: SlotCall): SlotCall => (c.status === 'playing' ? { ...c, status: 'done', doneAt: Date.now() } : c);
  const nowPlaying = (c: SlotCall) => `Now playing @${c.name}'s call: ${c.slot}!`;

  const state = await update<SlotCalls>(
    TABLE,
    (s) => {
      if (route === 'settings') {
        const next = { ...s, open: 'open' in body ? Boolean(body.open) : s.open, announce: 'announce' in body ? Boolean(body.announce) : s.announce };
        if (next.open !== s.open) line = next.open ? 'Slot calls are open! Type !call and the name of the slot you want played.' : 'Slot calls are closed. Thanks for the calls!';
        return next;
      }

      if (route === 'clear') return { ...s, calls: body.all ? [] : s.calls.filter((c) => c.status === 'waiting' || c.status === 'playing') };

      if (route === 'next' || route === 'random') {
        const waiting = s.calls.filter((c) => c.status === 'waiting');
        const upNext = route === 'random' && waiting.length ? waiting[randomInt(waiting.length)] : waiting[0];
        if (!upNext && (route === 'random' || !s.calls.some((c) => c.status === 'playing'))) throw new InputError('Nothing is waiting in the queue.');
        if (upNext) line = route === 'random' ? `The roll picks @${upNext.name}'s call: ${upNext.slot} is playing now!` : nowPlaying(upNext);
        return { ...s, calls: s.calls.map((c) => (c.id === upNext?.id ? { ...c, status: 'playing' as const } : finish(c))) };
      }

      const m = /^([\w-]+)\/(play|result|skip|reopen|delete)$/.exec(route);
      if (!m) throw new InputError('Not found.', 404);
      const [, id, action] = m;
      const target = s.calls.find((c) => c.id === id);
      if (!target) throw new InputError('That call is no longer in the list.', 404);

      if (action === 'delete') return { ...s, calls: s.calls.filter((c) => c.id !== id) };

      if (action === 'play') {
        line = nowPlaying(target);
        return { ...s, calls: s.calls.map((c) => (c.id === id ? { ...c, status: 'playing' as const, bet: null, win: null, doneAt: null } : finish(c))) };
      }

      let next: SlotCall;
      if (action === 'result') {
        const given = (raw: unknown, label: string) => (raw === null || raw === undefined || raw === '' ? null : amount(raw, label));
        const bet = given(body.bet, 'The bet');
        const win = given(body.win, 'The win');
        next = { ...target, status: 'done', bet, win, doneAt: target.doneAt ?? Date.now() };
        if (win !== null) line = `@${target.name}'s call ${target.slot} paid ${money(win)}${bet ? ` (${formatMult(win / bet)})` : ''}!`;
      } else if (action === 'skip') {
        next = { ...target, status: 'skipped', doneAt: Date.now() };
      } else {
        next = { ...target, status: 'waiting', bet: null, win: null, doneAt: null };
      }
      return { ...s, calls: s.calls.map((c) => (c.id === id ? next : c)) };
    },
    EMPTY,
  );

  if (line && state.announce) sendChat(line);
  if (route === 'settings' && 'open' in body) logActivity(ctx.actor, state.open ? 'Opened slot calls' : 'Closed slot calls');
  if (route === 'clear') logActivity(ctx.actor, body.all ? 'Cleared every slot call' : 'Cleared the finished slot calls');
  return json(200, state);
};
