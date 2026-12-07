import 'server-only';

import { fetchRoobetRows, roobetToken, type RoobetRow } from '@/lib/roobet';
import { BOARD, ROOBET } from '@/lib/site';
import { currentPeriod, periodAt } from '@/lib/standings';
import { logActivity } from './activity';
import { allPlayers } from './auth';
import { adjustBerries, balanceOf, creditBatch } from './berries';
import { onChat, onSub, parseCommand, subsSeen } from './chatbus';
import type { EarnRule } from '@/lib/types';
import { InputError, json, needPost, newId, whole, type Handler } from './http';
import { botStatus, sendChat } from './kick/bot';
import { channelSlug, chatStatus, isLive, liveStatus } from './kick/chat';
import { read, update } from './store';

/**
 * How viewers earn Berries. Four rules, each with its own figures:
 *
 *   Chat on stream   `chatAmount` for a message, at most one paid message every
 *                    `chatGapSeconds`, and no more than `chatDailyCap` a day.
 *   Hang out live    `hangAmount` for every hour spent in chat. Time counts
 *                    from one message to the next as long as they are no more
 *                    than `hangIdleMinutes` apart; a longer silence is not
 *                    counted, and the clock picks up at the next message.
 *   Sub or gift      `subAmount` for subscribing (a renewal counts), and
 *                    `giftAmount` to the gifter for every sub they gift.
 *   Wager on Roobet  `wagerAmount` for every `wagerStep` dollars wagered under
 *                    the code, to players who have put their Roobet name on
 *                    their account. See "wagers" below.
 *
 * Chat and hanging out are paid only while the stream is live, unless
 * `onlyLive` is off. Subs are paid whenever they happen. The bot's own account
 * and the streamer's are never paid. Berries are kept by Kick name, so a
 * viewer who has never logged in to the site is paid all the same. A day is a
 * UTC day.
 *
 *   in chat   !berries                     the bot answers "@name you have N Berries."
 *                                          (once per viewer per 30 s)
 *
 *   GET  /api/admin/earn                   { settings, status }
 *   POST /api/admin/earn                   any of the settings
 *                                          or { action: 'pay' }: write what is owed to the
 *                                          ledger now instead of at the next minute
 *
 * Settings are in the `earn` table. Each viewer's counters for the day (what
 * chat has paid them, when, and their time towards the next hour) are in
 * `earnDay`, so a restart loses at most the last minute.
 *
 * Paying a Berry at a time would mean a write per message, so what is earned
 * is held in memory and written once a minute: one ledger write, and one line
 * in the Berries log that is kept up to date for half an hour before a new one
 * is started. A sub is paid at once, on a line of its own.
 *
 * The runtime is on globalThis: Next bundles this module more than once (the
 * API routes, the shop page, the start-up hook) and reloads it in development,
 * and there must still be one set of counters and one timer.
 */

const TABLE = 'earn';
const DAY_TABLE = 'earnDay';
const BEAT_MS = 15_000;
const FLUSH_MS = 60_000;
const ROLL_MS = 30 * 60_000;
const HOUR_MS = 60 * 60_000;
const ASK_GAP_MS = 30_000;
const MAX_VIEWERS = 20_000;
const WAGER_TABLE = 'earnWager';
/** How often Roobet is asked what has been wagered. Roobet itself only updates hourly. */
const WAGER_MS = 10 * 60_000;

export type EarnSettings = {
  enabled: boolean;
  onlyLive: boolean;
  chatAmount: number;
  chatGapSeconds: number;
  chatDailyCap: number;
  hangAmount: number;
  hangIdleMinutes: number;
  subAmount: number;
  giftAmount: number;
  /** Berries for every `wagerStep` dollars wagered on Roobet. 0 turns the rule off. */
  wagerAmount: number;
  wagerStep: number;
};

export const EARN_DEFAULTS: EarnSettings = {
  enabled: true,
  onlyLive: true,
  chatAmount: 1,
  chatGapSeconds: 60,
  chatDailyCap: 150,
  hangAmount: 10,
  hangIdleMinutes: 15,
  subAmount: 25,
  giftAmount: 25,
  wagerAmount: 10,
  wagerStep: 50,
};

const KEYS = Object.keys(EARN_DEFAULTS) as (keyof EarnSettings)[];

/** One viewer's day. */
type Viewer = {
  name: string;
  /** Berries chat has paid them today, against the daily cap. */
  chat: number;
  /** When chat last paid them. */
  chatAt: number;
  /** When they last typed while it counted. */
  seenAt: number;
  /** Time in chat that has not made a full hour yet. */
  hangMs: number;
};
type Day = { day: string; viewers: Record<string, Viewer>; paid: { chat: number; hang: number; subs: number } };

/**
 * What Roobet wagers have paid in the month running, by Roobet id.
 *
 * `base` is what a player had already wagered this month when they were first
 * counted: nothing from before then is paid, so adding a Roobet name pays for
 * what is wagered from then on and not for the weeks before. `counted` is how
 * many dollars past that have been turned into Berries. `known` is every id
 * counted in any month: for those, a new month counts from its first dollar.
 */
type WagerBook = { period: string; base: Record<string, number>; counted: Record<string, number>; known: Record<string, 1>; paid: number };

type Runtime = {
  v: 3;
  day: Day | null;
  loading: Promise<Day> | null;
  /** Earned and not yet written to the ledger: lower-cased Kick name → who and how much. */
  owed: Map<string, { name: string; amount: number }>;
  /** Whether the day's counters have changed since they were last saved. */
  dirty: boolean;
  flushing: Promise<void> | null;
  lastFlushAt: number;
  /** The log line being kept up to date. */
  roll: { id: string; startedAt: number; day: string; total: number; names: Set<string> } | null;
  lastSub: { at: number; text: string } | null;
  /** When each viewer last had an answer to !berries. */
  asked: Map<string, number>;
  /** The last look at Roobet's wagers: when, what went wrong, and what the month has paid so far. */
  wager: { at: number; busy: boolean; error: string | null; paid: number; linked: number };
  timer: ReturnType<typeof setInterval> | null;
  /** The newest copy of this module's tick: the one timer always calls this. */
  beat: (() => void) | null;
};

const holder = globalThis as typeof globalThis & { __shmekuEarn?: Runtime };
// A server that was running the earlier rules has their runtime here: stop its timer and start clean.
const old = holder.__shmekuEarn as (Partial<Runtime> & { timer?: ReturnType<typeof setInterval> | null }) | undefined;
if (old && old.v !== 3) {
  if (old.timer) clearInterval(old.timer);
  holder.__shmekuEarn = undefined;
}
const rt = (holder.__shmekuEarn ??= {
  v: 3,
  day: null,
  loading: null,
  owed: new Map(),
  dirty: false,
  flushing: null,
  lastFlushAt: Date.now(),
  roll: null,
  lastSub: null,
  asked: new Map(),
  wager: { at: 0, busy: false, error: null, paid: 0, linked: 0 },
  timer: null,
  beat: null,
});

/** What is saved, with anything missing (or left over from the earlier rules) filled from the defaults. */
export async function earnSettings(): Promise<EarnSettings> {
  const saved = await read<Partial<EarnSettings>>(TABLE, {});
  const s = { ...EARN_DEFAULTS };
  for (const k of KEYS) {
    const value = saved[k];
    if (typeof value === typeof EARN_DEFAULTS[k]) (s as Record<string, number | boolean>)[k] = value as number | boolean;
  }
  return s;
}

/** The rules as the shop and the home page say them: none while earning is off, and a rule set to nothing is left out. */
export function earnRules(s: EarnSettings): EarnRule[] {
  if (!s.enabled) return [];
  const gap = s.chatGapSeconds >= 120 && s.chatGapSeconds % 60 === 0 ? `${s.chatGapSeconds / 60} min` : `${s.chatGapSeconds}s`;
  const rules: EarnRule[] = [];
  if (s.chatAmount > 0) rules.push({ title: 'Chat on Stream', amount: s.chatAmount, per: 'per message', note: `once every ${gap} · up to ${s.chatDailyCap.toLocaleString('en-US')} a day` });
  if (s.hangAmount > 0) rules.push({ title: 'Hang Out Live', amount: s.hangAmount, per: 'per hour', note: `keep chatting — at least every ${s.hangIdleMinutes} min` });
  if (s.subAmount > 0 || s.giftAmount > 0)
    rules.push({
      title: 'Sub or Gift',
      amount: s.subAmount || s.giftAmount,
      per: s.subAmount > 0 ? 'per sub' : 'per gifted sub',
      note: s.subAmount > 0 && s.giftAmount > 0 ? `${s.giftAmount.toLocaleString('en-US')} per gifted sub, on Kick` : 'on Kick',
    });
  // Without the Roobet token nothing can be read, so the rule is not promised.
  if (s.wagerAmount > 0 && roobetToken())
    rules.push({
      title: `Wager on ${ROOBET.name}`,
      amount: s.wagerAmount,
      per: `per $${s.wagerStep.toLocaleString('en-US')} wagered`,
      note: `under code ${ROOBET.code} · with your ${ROOBET.name} name on your account`,
    });
  return rules;
}

const berries = (n: number) => (n === 1 ? '1 Berry' : `${n.toLocaleString('en-US')} Berries`);
const viewers = (n: number) => (n === 1 ? '1 viewer' : `${n.toLocaleString('en-US')} viewers`);
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const emptyDay = (day: string): Day => ({ day, viewers: {}, paid: { chat: 0, hang: 0, subs: 0 } });

/* -------------------------------------------------------------------- day */

/** Today's counters: read from the store once, and started again when the UTC day turns. */
async function today(): Promise<Day> {
  const key = dayKey(Date.now());
  if (!rt.day) {
    rt.loading ??= read<Day>(DAY_TABLE, emptyDay(key))
      .then((saved) => {
        rt.day ??= saved && typeof saved === 'object' && saved.viewers && saved.paid ? saved : emptyDay(key);
        return rt.day;
      })
      .finally(() => {
        rt.loading = null;
      });
    await rt.loading;
  }
  if (!rt.day || rt.day.day !== key) {
    rt.day = emptyDay(key);
    rt.dirty = true;
  }
  return rt.day;
}

function owe(key: string, name: string, amount: number) {
  const cur = rt.owed.get(key);
  if (cur) {
    cur.amount += amount;
    cur.name = name;
  } else rt.owed.set(key, { name, amount });
}

/** Who is never paid: the bot's own account and the streamer's. */
async function unpaid(): Promise<Set<string>> {
  const bot = (await botStatus()).username?.toLowerCase();
  return new Set([channelSlug().toLowerCase(), bot ?? ''].filter(Boolean));
}

/* ------------------------------------------------------------------- chat */

/** One message from a viewer: count it towards their hour, and pay it if it is due. */
async function note(key: string, name: string) {
  const s = await earnSettings();
  if (!s.enabled || (s.chatAmount === 0 && s.hangAmount === 0)) return;
  if ((await unpaid()).has(key)) return;
  if (s.onlyLive && !(await isLive())) return;

  const day = await today();
  // Everything from here to the end happens in one go, so two messages cannot be counted against the same figures.
  let v = day.viewers[key];
  if (!v) {
    if (Object.keys(day.viewers).length >= MAX_VIEWERS) return;
    v = day.viewers[key] = { name, chat: 0, chatAt: 0, seenAt: 0, hangMs: 0 };
  }
  v.name = name;
  const now = Date.now();

  if (s.hangAmount > 0) {
    const gap = now - v.seenAt;
    if (v.seenAt > 0 && gap > 0 && gap <= s.hangIdleMinutes * 60_000) v.hangMs += gap;
    while (v.hangMs >= HOUR_MS) {
      v.hangMs -= HOUR_MS;
      owe(key, name, s.hangAmount);
      day.paid.hang += s.hangAmount;
    }
  }
  v.seenAt = now;

  if (s.chatAmount > 0 && v.chat < s.chatDailyCap && now - v.chatAt >= s.chatGapSeconds * 1000) {
    const amount = Math.min(s.chatAmount, s.chatDailyCap - v.chat);
    v.chat += amount;
    v.chatAt = now;
    owe(key, name, amount);
    day.paid.chat += amount;
  }
  rt.dirty = true;
}

onChat('earn', async (msg) => {
  const name = msg.username.trim();
  if (!name || name.length > 40) return;
  const key = name.toLowerCase();
  await note(key, name);

  if (parseCommand(msg.text)?.command !== 'berries') return;
  const now = Date.now();
  if (now - (rt.asked.get(key) ?? 0) < ASK_GAP_MS) return;
  if (rt.asked.size > 2000) for (const [k, t] of rt.asked) if (now - t >= ASK_GAP_MS) rt.asked.delete(k);
  rt.asked.set(key, now);
  // What they have earned in the last minute counts, written down yet or not.
  sendChat(`@${name} you have ${berries((await balanceOf(name)) + (rt.owed.get(key)?.amount ?? 0))}.`);
});

/* ------------------------------------------------------------------- subs */

onSub('earn', async (event) => {
  const s = await earnSettings();
  if (!s.enabled) return;
  const name = event.username.trim();
  if (!name || name.length > 40 || (await unpaid()).has(name.toLowerCase())) return;
  const count = Math.min(Math.max(1, Math.floor(event.count)), 1000);
  const total = (event.kind === 'gift' ? s.giftAmount : s.subAmount) * count;
  if (total <= 0) return;

  const reason = event.kind === 'gift' ? `Gifted ${count === 1 ? 'a sub' : `${count} subs`} on Kick` : 'Subscribed on Kick';
  await adjustBerries(name, total, { kind: 'sub', reason, by: 'kick' });
  const day = await today();
  day.paid.subs += total;
  rt.dirty = true;
  rt.lastSub = { at: Date.now(), text: `${name} ${reason.charAt(0).toLowerCase()}${reason.slice(1)}, ${berries(total)}.` };
});

/* ----------------------------------------------------------------- wagers */

const periodKey = (p: { start: Date }) => p.start.toISOString();
const emptyBook = (period: string, known: Record<string, 1> = {}): WagerBook => ({ period, base: {}, counted: {}, known, paid: 0 });
const players = (n: number) => (n === 1 ? '1 player' : `${n.toLocaleString('en-US')} players`);

/**
 * Work out what one month's wagers owe, and mark it in the book.
 *
 * `rows` is Roobet's figure for every player under the code; `kickOf` is the
 * Kick name each linked Roobet name belongs to. Whole steps are paid and the
 * rest carries over: $120 wagered at $50 a step pays two and keeps $20 towards
 * the third. A month that has closed (`closing`) only settles players already
 * in the book: nobody is started on a month that is over.
 */
function settle(rows: RoobetRow[], book: WagerBook, kickOf: Map<string, string>, s: EarnSettings, closing: boolean) {
  const due: { name: string; amount: number }[] = [];
  for (const row of rows) {
    const kick = row.username ? kickOf.get(row.username.toLowerCase()) : undefined;
    if (!kick) continue;
    const id = String(row.uid || row.username.toLowerCase());
    // The figure the leaderboard ranks, so a 99%-RTP game earns as little here as it does there.
    const wagered = Math.max(0, Number((BOARD.weighted ? row.weightedWagered : undefined) ?? row.wagered ?? 0) || 0);
    if (!(id in book.base)) {
      if (closing) continue;
      book.base[id] = book.known[id] ? 0 : wagered;
      book.known[id] = 1;
    }
    const steps = Math.floor((wagered - book.base[id] - (book.counted[id] ?? 0)) / s.wagerStep);
    if (steps <= 0) continue;
    book.counted[id] = (book.counted[id] ?? 0) + steps * s.wagerStep;
    due.push({ name: kick, amount: steps * s.wagerAmount });
  }
  return due;
}

/**
 * Ask Roobet what has been wagered and pay what is due. The book is saved
 * before the Berries are written, and put back if writing them fails, so a
 * crash in between can lose a payout but can never pay one twice.
 */
async function payWagers(): Promise<void> {
  const s = await earnSettings();
  if (!s.enabled || s.wagerAmount <= 0 || !roobetToken()) return;

  const skip = await unpaid();
  const kickOf = new Map<string, string>();
  for (const p of await allPlayers()) {
    if (p.roobet && !skip.has(p.kick.username.toLowerCase()) && !kickOf.has(p.roobet.toLowerCase())) kickOf.set(p.roobet.toLowerCase(), p.kick.username);
  }
  rt.wager.linked = kickOf.size;

  const now = currentPeriod();
  const saved = await read<WagerBook>(WAGER_TABLE, emptyBook(periodKey(now)));
  const before = structuredClone(saved);
  let book = saved;
  const due: { name: string; amount: number }[] = [];

  // The month has turned since the last look: pay what its last hours earned, then open the new one.
  if (book.period !== periodKey(now)) {
    const closed = periodAt(new Date(book.period));
    if (kickOf.size > 0) due.push(...settle(await fetchRoobetRows(closed.start, closed.end), book, kickOf, s, true));
    book = emptyBook(periodKey(now), book.known);
  }
  if (kickOf.size > 0) due.push(...settle(await fetchRoobetRows(now.start, now.end), book, kickOf, s, false));

  // One line each, however many months or steps it came from.
  const each = new Map<string, { name: string; amount: number }>();
  for (const d of due) {
    const cur = each.get(d.name.toLowerCase());
    if (cur) cur.amount += d.amount;
    else each.set(d.name.toLowerCase(), { ...d });
  }
  const total = [...each.values()].reduce((sum, d) => sum + d.amount, 0);
  book.paid += total;
  rt.wager.paid = book.paid;

  if (JSON.stringify(book) === JSON.stringify(before)) return;
  await update<WagerBook>(WAGER_TABLE, () => book, emptyBook(book.period));
  if (total === 0) return;
  try {
    const list = [...each.values()];
    await creditBatch(list, {
      id: newId(4),
      kick: list.length === 1 ? list[0].name : players(list.length),
      delta: total,
      kind: 'wager',
      reason: `Wagered on ${ROOBET.name}: ${berries(s.wagerAmount)} per $${s.wagerStep.toLocaleString('en-US')}`,
      by: 'roobet',
    });
  } catch (err) {
    await update<WagerBook>(WAGER_TABLE, () => before, emptyBook(before.period));
    rt.wager.paid = before.paid;
    throw err;
  }
}

/** One look at a time, and a failed one is said in the admin panel rather than thrown at the timer. */
async function checkWagers(): Promise<void> {
  if (rt.wager.busy) return;
  rt.wager.busy = true;
  rt.wager.at = Date.now();
  try {
    await payWagers();
    rt.wager.error = null;
  } catch (err) {
    rt.wager.error = err instanceof Error ? err.message.slice(0, 200) : 'Roobet could not be read.';
    console.error('[earn] could not pay for wagers:', rt.wager.error);
  } finally {
    rt.wager.busy = false;
  }
}

/* ------------------------------------------------------------------ flush */

/**
 * Write what is owed to the ledger and save the day's counters. What is owed
 * is taken and emptied before anything is awaited, so nothing can be written
 * twice; if the write fails it is put back for the next try.
 */
function flush(): Promise<void> {
  rt.flushing ??= (async () => {
    const batch = rt.owed;
    rt.owed = new Map();
    rt.lastFlushAt = Date.now();
    try {
      if (batch.size > 0) {
        const now = Date.now();
        const day = dayKey(now);
        if (!rt.roll || rt.roll.day !== day || now - rt.roll.startedAt >= ROLL_MS) rt.roll = { id: newId(4), startedAt: now, day, total: 0, names: new Set() };
        const roll = rt.roll;
        let sum = 0;
        for (const [key, { amount }] of batch) {
          roll.names.add(key);
          sum += amount;
        }
        roll.total += sum;
        const since = new Date(roll.startedAt).toISOString().slice(11, 16);
        await creditBatch([...batch.values()], {
          id: roll.id,
          kick: viewers(roll.names.size),
          delta: roll.total,
          kind: 'chat',
          reason: `Chatting and hanging out since ${since} UTC`,
          by: 'chat',
        });
      }
      if (rt.dirty && rt.day) {
        rt.dirty = false;
        const snapshot = rt.day;
        await update<Day>(DAY_TABLE, () => snapshot, emptyDay(snapshot.day));
      }
    } catch (err) {
      for (const [key, { name, amount }] of batch) owe(key, name, amount);
      rt.dirty = true;
      throw err;
    }
  })().finally(() => {
    rt.flushing = null;
  });
  return rt.flushing;
}

/** Every few seconds: is there anything to write, and has a minute gone by? */
async function beat() {
  try {
    if ((rt.owed.size > 0 || rt.dirty) && Date.now() - rt.lastFlushAt >= FLUSH_MS) await flush();
  } catch (err) {
    console.error('[earn] could not write down what chat earned', err);
  }
  if (Date.now() - rt.wager.at >= WAGER_MS) await checkWagers();
}

rt.beat = () => void beat();
if (!rt.timer) {
  rt.timer = setInterval(() => rt.beat?.(), BEAT_MS);
  // The timer must never be what keeps a stopping server alive.
  rt.timer.unref?.();
}

/* ---------------------------------------------------------------- handler */

async function report() {
  const [settings, , bot, day] = await Promise.all([earnSettings(), isLive(), botStatus(), today()]);
  const live = liveStatus();
  const chat = chatStatus();
  let owed = 0;
  for (const { amount } of rt.owed.values()) owed += amount;
  return {
    settings,
    status: {
      live: live.live,
      liveCheckedAt: live.checkedAt,
      liveError: live.error,
      /** Viewers who have typed in chat today while it counted. */
      viewers: Object.keys(day.viewers).length,
      paid: day.paid,
      /** Earned in the last minute and not in the ledger yet. */
      owed,
      /** Whether subs can reach the site: the chat socket, or Kick's webhook. */
      subsHeard: chat.socket === 'open' || chat.webhook.subscribed,
      subsSeen: subsSeen().total,
      lastSub: rt.lastSub,
      /** Whether !berries can be answered: the bot account's name, or null. */
      bot: bot.username,
      /** Wagers: whether Roobet can be read, how many players have a Roobet name on their account, and the month so far. */
      wager: { ready: Boolean(roobetToken()), linked: rt.wager.linked, paid: rt.wager.paid, checkedAt: rt.wager.at || null, error: rt.wager.error },
    },
  };
}

const LIMITS: Record<Exclude<keyof EarnSettings, 'enabled' | 'onlyLive'>, { label: string; min: number; max: number }> = {
  chatAmount: { label: 'Berries per message', min: 0, max: 1000 },
  chatGapSeconds: { label: 'Seconds between paid messages', min: 1, max: 3600 },
  chatDailyCap: { label: 'The most chat pays in a day', min: 1, max: 100_000 },
  hangAmount: { label: 'Berries per hour', min: 0, max: 10_000 },
  hangIdleMinutes: { label: 'Minutes of silence allowed', min: 1, max: 60 },
  subAmount: { label: 'Berries per sub', min: 0, max: 100_000 },
  giftAmount: { label: 'Berries per gifted sub', min: 0, max: 100_000 },
  wagerAmount: { label: 'Berries for wagering', min: 0, max: 100_000 },
  wagerStep: { label: 'Dollars wagered for each payout', min: 1, max: 1_000_000 },
};

export const handleEarn: Handler = async (ctx) => {
  const { path, method, body } = ctx;
  if (path !== '/api/admin/earn') return null;
  if (method === 'GET') return json(200, await report());
  needPost(ctx);

  if (body.action !== undefined) {
    if (body.action === 'wagers') await checkWagers();
    else if (body.action === 'pay') await flush();
    else throw new InputError('Not found.', 404);
    return json(200, await report());
  }

  const before = await earnSettings();
  const next: EarnSettings = { ...before };
  for (const key of ['enabled', 'onlyLive'] as const) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'boolean') throw new InputError('Send true or false.');
    next[key] = body[key];
  }
  for (const [key, { label, min, max }] of Object.entries(LIMITS) as [keyof typeof LIMITS, (typeof LIMITS)[keyof typeof LIMITS]][]) {
    if (key in body) next[key] = whole(body[key], label, min, max);
  }
  await update<Partial<EarnSettings>>(TABLE, () => next, {});

  if (KEYS.some((k) => next[k] !== before[k]))
    logActivity(
      ctx.actor,
      next.enabled
        ? `Earning Berries: ${berries(next.chatAmount)} a message (every ${next.chatGapSeconds}s, up to ${next.chatDailyCap.toLocaleString('en-US')} a day), ${berries(next.hangAmount)} an hour, ${berries(next.subAmount)} a sub, ${berries(next.giftAmount)} a gifted sub, ${next.wagerAmount > 0 ? `${berries(next.wagerAmount)} per $${next.wagerStep.toLocaleString('en-US')} wagered` : 'nothing for wagers'}${next.onlyLive ? ', chat only while live' : ', live or not'}`
        : 'Earning Berries: off',
    );
  return json(200, await report());
};
