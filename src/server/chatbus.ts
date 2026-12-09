import 'server-only';

import { background } from './runtime';

/**
 * Where Kick chat messages meet the features that answer them.
 *
 *   emitChat(msg)            called by the chat listener (./kick/chat.ts)
 *   onChat('calls', fn)      a feature listens; the same name replaces itself
 *   parseCommand('!call x')  → { command: 'call', args: ['x'] }
 *
 * Chat arrives twice when both sources are up (Kick's socket and its webhook),
 * so every message is remembered for ten minutes and a repeat is dropped. The
 * bus lives on globalThis because Next bundles the listener and the API routes
 * separately, and handlers are kept by name so a reloaded module replaces its
 * old self instead of answering twice.
 */

export type ChatMessage = {
  /** Kick's id for the message, the same from both sources; null if it had none. */
  id: string | null;
  /** The sender's Kick user id. */
  kickId: string;
  username: string;
  text: string;
  /** When it was sent, in milliseconds. */
  at: number;
  /** Badge types: 'broadcaster', 'moderator', 'vip', 'subscriber', … */
  badges: string[];
  /** The sender's Kick profile picture (https), when the source says it: the webhook does, the socket does not. */
  avatar?: string | null;
};

type ChatHandler = (msg: ChatMessage) => void | Promise<void>;
type Bus = { handlers: Map<string, ChatHandler>; seen: Map<string, number>; total: number; lastAt: number | null };

const REMEMBER_MS = 10 * 60_000;
const REMEMBER_MAX = 5000;

const holder = globalThis as typeof globalThis & { __shmekuChat?: Bus };
const bus = (holder.__shmekuChat ??= { handlers: new Map(), seen: new Map(), total: 0, lastAt: null });

export function onChat(name: string, handler: ChatHandler) {
  bus.handlers.set(name, handler);
}

/** Hand a message to every feature. False if it had been seen already. */
export function emitChat(msg: ChatMessage): boolean {
  const now = Date.now();
  const key = msg.id ?? `${msg.kickId}:${msg.at}:${msg.text}`;
  if (bus.seen.has(key)) return false;
  bus.seen.set(key, now);
  if (bus.seen.size > REMEMBER_MAX) {
    // A Map keeps insertion order: the oldest are first.
    for (const [k, t] of bus.seen) {
      if (bus.seen.size <= REMEMBER_MAX && now - t < REMEMBER_MS) break;
      bus.seen.delete(k);
    }
  }

  bus.total += 1;
  bus.lastAt = now;
  for (const [name, handler] of bus.handlers) {
    // One feature failing must not stop the others, or the listener.
    background(
      Promise.resolve()
        .then(() => handler(msg))
        .catch((err) => console.error(`[chat] "${name}" could not handle a message`, err)),
    );
  }
  return true;
}

/** How many messages have come through since the server started, and when the last one did. */
export const chatSeen = () => ({ total: bus.total, lastAt: bus.lastAt });

/** "!call sweet bonanza" → { command: 'call', args: ['sweet', 'bonanza'], rest: 'sweet bonanza' }. */
export function parseCommand(text: string): { command: string; args: string[]; rest: string } | null {
  const m = /^\s*!([a-z0-9_]+)\b\s*(.*)$/i.exec(text);
  if (!m) return null;
  const rest = m[2].replace(/\s+/g, ' ').trim();
  return { command: m[1].toLowerCase(), args: rest ? rest.split(' ') : [], rest };
}

/* ------------------------------------------------------------------- subs */

/**
 * A subscription to the channel, or a batch of gifted ones.
 *
 *   emitSub(event)        called by the chat listener (./kick/chat.ts)
 *   onSub('earn', fn)     a feature listens; the same name replaces itself
 *
 * Like chat, a sub can arrive twice (Kick's socket and its webhook), and
 * neither copy carries an id, so one is told from the next by who it was:
 * the same viewer subscribing, or the same gifter with the same giftees,
 * counts once in ten minutes. Whoever a sub was gifted to is remembered too,
 * so the notice of their new sub is not mistaken for one they bought.
 */
export type SubEvent = {
  kind: 'sub' | 'gift';
  /** Who subscribed, or who gifted. */
  username: string;
  /** How many subs: 1 for a viewer's own, the number of giftees for a gift. */
  count: number;
  /** Who the gifted subs went to; empty for a viewer's own. */
  giftees: string[];
};

type SubHandler = (event: SubEvent) => void | Promise<void>;
type SubBus = { handlers: Map<string, SubHandler>; seen: Map<string, number>; total: number; lastAt: number | null };

const subHolder = globalThis as typeof globalThis & { __shmekuSubs?: SubBus };
const subs = (subHolder.__shmekuSubs ??= { handlers: new Map(), seen: new Map(), total: 0, lastAt: null });

export function onSub(name: string, handler: SubHandler) {
  subs.handlers.set(name, handler);
}

/** Hand a sub or a gift to every feature. False if it had been seen already. */
export function emitSub(event: SubEvent): boolean {
  const now = Date.now();
  for (const [k, t] of subs.seen) if (now - t >= REMEMBER_MS) subs.seen.delete(k);

  const who = event.username.trim().toLowerCase();
  const giftees = event.giftees.map((g) => g.trim().toLowerCase()).filter(Boolean);
  if (!who || event.count < 1) return false;
  const key = event.kind === 'gift' ? `gift:${who}:${event.count}:${[...giftees].sort().join(',')}` : `sub:${who}`;
  if (subs.seen.has(key)) return false;
  subs.seen.set(key, now);
  for (const g of giftees) subs.seen.set(`sub:${g}`, now);

  subs.total += 1;
  subs.lastAt = now;
  for (const [name, handler] of subs.handlers) {
    background(
      Promise.resolve()
        .then(() => handler(event))
        .catch((err) => console.error(`[subs] "${name}" could not handle a sub`, err)),
    );
  }
  return true;
}

/** How many subs and gifts have come through since the server started, and when the last one did. */
export const subsSeen = () => ({ total: subs.total, lastAt: subs.lastAt });
