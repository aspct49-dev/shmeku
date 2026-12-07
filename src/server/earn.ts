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
import { serverless } from './runtime';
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
 * `earnDay`, together with what has been earned and not yet paid out.
 *
 * Paying a Berry at a time would mean a ledger write per message, so what is
 * earned is added to `earnDay` as it happens and moved to the ledger once a
 * minute: one ledger write, and one line in the Berries log that is kept up to
 * date for half an hour before a new one is started. A sub is paid at once, on
 * a line of its own. Nothing that matters is held in memory, so the site can
 * be stopped, or answered from several copies at once (a serverless host),
 * without losing or doubling a payout.
 *
 * The runtime is on globalThis: Next bundles this module more than once (the
 * API routes, the shop page, the start-up hook) and reloads it in development,
 * and there must still be one timer.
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
const RUN_TABLE = 'earnWagerRun';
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
type Owed = Record<string, { name: string; amount: number }>;
type Roll = { id: string; startedAt: number; total: number; names: string[] };
/**
 * The `earnDay` table. `viewers` and `owed` are keyed by '@' and the lower-cased
 * Kick name: the @ keeps a username from ever colliding with an object's own keys.
 */
type Day = {
  day: string;
  viewers: Record<string, Viewer>;
  paid: { chat: number; hang: number; subs: number };
  /** Earned and not yet written to the ledger. Kept over midnight: it is still owed. */
  owed: Owed;
  /** When what was owed was last written to the ledger. */
  flushedAt: number;
  /** The log line being kept up to date. */
  roll: Roll | null;
  lastSub: { at: number; text: string } | null;
};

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

/** The last look at Roobet's wagers: when, what went wrong, what the month has paid so far, and how many players have a Roobet name. */
type WagerRun = { at: number; error: string | null; paid: number; linked: number };
const noRun = (): WagerRun => ({ at: 0, error: null, paid: 0, linked: 0 });

type Runtime = {
  v: 4;
  /** When each viewer last had an answer to !berries. */
  asked: Map<string, number>;
  /** When this copy of the site last did its timed work. */
  tickAt: number;
  /** Whether this copy has counted a message since it last looked at what is owed, and when it looked. */
  noted: boolean;
  lookedAt: number;
  /** When the next look at Roobet is due, as far as this copy knows. */
  wagerNextAt: number;
  timer: ReturnType<typeof setInterval> | null;
  /** The newest copy of this module's tick: the one timer always calls this. */
  beat: (() => void) | null;
};

const holder = globalThis as typeof globalThis & { __shmekuEarn?: Runtime };
// A server that was running the earlier rules has their runtime here: stop its timer and start clean.
const old = holder.__shmekuEarn as { v?: number; timer?: ReturnType<typeof setInterval> | null } | undefined;
if (old && old.v !== 4) {
  if (old.timer) clearInterval(old.timer);
  holder.__shmekuEarn = undefined;
}
const rt = (holder.__shmekuEarn ??= { v: 4, asked: new Map(), tickAt: 0, noted: false, lookedAt: 0, wagerNextAt: 0, timer: null, beat: null });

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
const viewerKey = (name: string) => `@${name.toLowerCase()}`;

/* -------------------------------------------------------------------- day */

/**
 * The saved table as the counters for `key` (a UTC day). A day that has turned
 * starts its counters again, but what is owed is carried over: it was earned.
 * Tables saved by the earlier rules lack the newer fields.
 */
function dayFrom(saved: Partial<Day> | null | undefined, key: string): Day {
  const any = saved && typeof saved === 'object' ? saved : {};
  const same = any.day === key && Boolean(any.viewers) && Boolean(any.paid);
  return {
    day: key,
    viewers: same && any.viewers ? any.viewers : {},
    paid: same && any.paid ? any.paid : { chat: 0, hang: 0, subs: 0 },
    owed: any.owed && typeof any.owed === 'object' ? any.owed : {},
    flushedAt: Number(any.flushedAt) || 0,
    roll: any.roll && Array.isArray(any.roll.names) ? any.roll : null,
    lastSub: any.lastSub ?? null,
  };
}

const loadDay = async (now = Date.now()) => dayFrom(await read<Partial<Day>>(DAY_TABLE, {}), dayKey(now));
const changeDay = (fn: (day: Day) => void, now = Date.now()) =>
  update<Partial<Day>>(
    DAY_TABLE,
    (saved) => {
      const day = dayFrom(saved, dayKey(now));
      fn(day);
      return day;
    },
    {},
  );

/** Who is never paid: the bot's own account and the streamer's. */
async function unpaid(): Promise<Set<string>> {
  const bot = (await botStatus()).username?.toLowerCase();
  return new Set([channelSlug().toLowerCase(), bot ?? ''].filter(Boolean));
}

/* ------------------------------------------------------------------- chat */

/** One message from a viewer: count it towards their hour, and pay it if it is due. */
async function note(name: string) {
  const s = await earnSettings();
  if (!s.enabled || (s.chatAmount === 0 && s.hangAmount === 0)) return;
  if ((await unpaid()).has(name.toLowerCase())) return;
  if (s.onlyLive && !(await isLive())) return;

  const key = viewerKey(name);
  const now = Date.now();
  const chatDue = (v: Viewer) => s.chatAmount > 0 && v.chat < s.chatDailyCap && now - v.chatAt >= s.chatGapSeconds * 1000;

  // A busy chatter's every line would be a write. One that comes straight after
  // their last counted line, and is not due a Berry, is let go: the time it
  // would have added is added by their next counted line instead.
  const before = (await loadDay(now)).viewers[key];
  if (before && now - before.seenAt < Math.min(20_000, s.hangIdleMinutes * 6000) && !chatDue(before)) return;

  await changeDay((day) => {
    let v = day.viewers[key];
    if (!v) {
      if (Object.keys(day.viewers).length >= MAX_VIEWERS) return;
      v = day.viewers[key] = { name, chat: 0, chatAt: 0, seenAt: 0, hangMs: 0 };
    }
    v.name = name;
    let earned = 0;

    if (s.hangAmount > 0) {
      const gap = now - v.seenAt;
      if (v.seenAt > 0 && gap > 0 && gap <= s.hangIdleMinutes * 60_000) v.hangMs += gap;
      while (v.hangMs >= HOUR_MS) {
        v.hangMs -= HOUR_MS;
        earned += s.hangAmount;
        day.paid.hang += s.hangAmount;
      }
    }
    v.seenAt = Math.max(v.seenAt, now);

    if (chatDue(v)) {
      const amount = Math.min(s.chatAmount, s.chatDailyCap - v.chat);
      v.chat += amount;
      v.chatAt = now;
      earned += amount;
      day.paid.chat += amount;
    }
    if (earned > 0) day.owed[key] = { name, amount: (day.owed[key]?.amount ?? 0) + earned };
  }, now);
  rt.noted = true;
}

onChat('earn', async (msg) => {
  const name = msg.username.trim();
  if (!name || name.length > 40) return;
  await note(name);

  if (parseCommand(msg.text)?.command !== 'berries') return;
  const key = viewerKey(name);
  const now = Date.now();
  if (now - (rt.asked.get(key) ?? 0) < ASK_GAP_MS) return;
  if (rt.asked.size > 2000) for (const [k, t] of rt.asked) if (now - t >= ASK_GAP_MS) rt.asked.delete(k);
  rt.asked.set(key, now);
  // What they have earned in the last minute counts, written to the ledger yet or not.
  sendChat(`@${name} you have ${berries((await balanceOf(name)) + ((await loadDay()).owed[key]?.amount ?? 0))}.`);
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
  await changeDay((day) => {
    day.paid.subs += total;
    day.lastSub = { at: Date.now(), text: `${name} ${reason.charAt(0).toLowerCase()}${reason.slice(1)}, ${berries(total)}.` };
  });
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
 * Ask Roobet what has been wagered and pay what is due.
 *
 * Roobet is asked first; what is owed is then worked out inside the book's own
 * update, so two copies of the site looking at once cannot both pay the same
 * dollars. The book is saved before the Berries are written, and put back if
 * writing them fails, so a crash in between can lose a payout but can never
 * pay one twice. Returns the month's total and how many players are linked,
 * or null if the rule is off.
 */
async function payWagers(): Promise<{ paid: number; linked: number } | null> {
  const s = await earnSettings();
  if (!s.enabled || s.wagerAmount <= 0 || !roobetToken()) return null;

  const skip = await unpaid();
  const kickOf = new Map<string, string>();
  for (const p of await allPlayers()) {
    if (p.roobet && !skip.has(p.kick.username.toLowerCase()) && !kickOf.has(p.roobet.toLowerCase())) kickOf.set(p.roobet.toLowerCase(), p.kick.username);
  }

  const now = currentPeriod();
  const thisMonth = periodKey(now);
  // The month has turned since the last look: its last hours are paid, then the new one is opened.
  const peek = await read<WagerBook>(WAGER_TABLE, emptyBook(thisMonth));
  const closing = peek.period !== thisMonth ? peek.period : null;
  const closedRows = closing && kickOf.size > 0 ? await fetchRoobetRows(periodAt(new Date(closing)).start, periodAt(new Date(closing)).end) : [];
  const rows = kickOf.size > 0 ? await fetchRoobetRows(now.start, now.end) : [];

  const out: { before: WagerBook | null; each: Map<string, { name: string; amount: number }>; total: number } = { before: null, each: new Map(), total: 0 };
  const saved = await update<WagerBook>(
    WAGER_TABLE,
    (current) => {
      out.before = structuredClone(current);
      let book = current;
      const due: { name: string; amount: number }[] = [];
      if (book.period !== thisMonth) {
        if (book.period === closing) due.push(...settle(closedRows, book, kickOf, s, true));
        book = emptyBook(thisMonth, book.known);
      }
      due.push(...settle(rows, book, kickOf, s, false));

      // One line each, however many months or steps it came from.
      out.each = new Map();
      for (const d of due) {
        const cur = out.each.get(d.name.toLowerCase());
        if (cur) cur.amount += d.amount;
        else out.each.set(d.name.toLowerCase(), { ...d });
      }
      out.total = [...out.each.values()].reduce((sum, d) => sum + d.amount, 0);
      book.paid += out.total;
      return book;
    },
    emptyBook(thisMonth),
  );

  if (out.total > 0) {
    try {
      const list = [...out.each.values()];
      await creditBatch(list, {
        id: newId(4),
        kick: list.length === 1 ? list[0].name : players(list.length),
        delta: out.total,
        kind: 'wager',
        reason: `Wagered on ${ROOBET.name}: ${berries(s.wagerAmount)} per $${s.wagerStep.toLocaleString('en-US')}`,
        by: 'roobet',
      });
    } catch (err) {
      // Put the book back as it was, unless someone has written to it since.
      const mine = JSON.stringify(saved);
      await update<WagerBook>(WAGER_TABLE, (current) => (out.before && JSON.stringify(current) === mine ? out.before : current), emptyBook(thisMonth));
      throw err;
    }
  }
  return { paid: saved.paid, linked: kickOf.size };
}

/**
 * Look at Roobet if a look is due (`force`: now). Whoever writes the time first
 * makes the look, so two copies of the site do not both make it; a failed one
 * is said in the admin panel rather than thrown at the caller.
 */
async function checkWagers(force = false): Promise<void> {
  const now = Date.now();
  if (!force) {
    const last = (await read<WagerRun>(RUN_TABLE, noRun())).at;
    if (now - last < WAGER_MS) {
      rt.wagerNextAt = last + WAGER_MS;
      return;
    }
  }
  let mine = false;
  await update<WagerRun>(
    RUN_TABLE,
    (run) => {
      mine = force || now - run.at >= WAGER_MS;
      return mine ? { ...run, at: now } : run;
    },
    noRun(),
  );
  rt.wagerNextAt = now + WAGER_MS;
  if (!mine) return;

  let error: string | null = null;
  let figures: { paid: number; linked: number } | null = null;
  try {
    figures = await payWagers();
  } catch (err) {
    error = err instanceof Error ? err.message.slice(0, 200) : 'Roobet could not be read.';
    console.error('[earn] could not pay for wagers:', error);
  }
  await update<WagerRun>(RUN_TABLE, (run) => ({ ...run, error, ...(figures ?? {}) }), noRun());
}

/* ------------------------------------------------------------------ flush */

/**
 * Write what is owed to the ledger, if a minute has gone by since the last
 * time (`force`: now). What is owed is taken out of the day's table in the
 * same write that marks the time, so two copies of the site cannot both pay
 * it; if writing the ledger fails it is put back for the next try.
 */
async function flush(force = false): Promise<void> {
  const now = Date.now();
  const due = (day: Day) => Object.keys(day.owed).length > 0 && (force || now - day.flushedAt >= FLUSH_MS);
  if (!due(await loadDay(now))) return;

  const out: { batch: Owed; roll: Roll | null; sum: number } = { batch: {}, roll: null, sum: 0 };
  await update<Partial<Day>>(
    DAY_TABLE,
    (saved) => {
      // The counters are left as they are: only a message turns the day over.
      const day = dayFrom(saved, typeof saved?.day === 'string' ? saved.day : dayKey(now));
      out.batch = {};
      out.roll = null;
      if (!due(day)) return day;

      if (!day.roll || now - day.roll.startedAt >= ROLL_MS) day.roll = { id: newId(4), startedAt: now, total: 0, names: [] };
      const names = new Set(day.roll.names);
      out.sum = 0;
      for (const [key, { amount }] of Object.entries(day.owed)) {
        names.add(key);
        out.sum += amount;
      }
      day.roll.names = [...names];
      day.roll.total += out.sum;
      out.batch = day.owed;
      out.roll = structuredClone(day.roll);
      day.owed = {};
      day.flushedAt = now;
      return day;
    },
    {},
  );

  const roll = out.roll as Roll | null;
  const batch = Object.entries(out.batch);
  if (!roll || batch.length === 0) return;
  try {
    await creditBatch(
      batch.map(([, owed]) => owed),
      {
        id: roll.id,
        kick: viewers(roll.names.length),
        delta: roll.total,
        kind: 'chat',
        reason: `Chatting and hanging out since ${new Date(roll.startedAt).toISOString().slice(11, 16)} UTC`,
        by: 'chat',
      },
    );
  } catch (err) {
    await update<Partial<Day>>(
      DAY_TABLE,
      (saved) => {
        const day = dayFrom(saved, typeof saved?.day === 'string' ? saved.day : dayKey(now));
        for (const [key, { name, amount }] of batch) day.owed[key] = { name, amount: (day.owed[key]?.amount ?? 0) + amount };
        if (day.roll?.id === roll.id) day.roll.total -= out.sum;
        return day;
      },
      {},
    );
    throw err;
  }
}

/**
 * The timed work: write down what chat has earned, and look at Roobet. A server
 * that stays up calls this from a timer; a serverless host calls it after it
 * has answered a request (./api.ts) and from its daily cron. It looks at the
 * store only when there may be something to do, so being called often is cheap.
 */
export async function tick(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - rt.tickAt < BEAT_MS) return;
  rt.tickAt = now;
  try {
    if (force || rt.noted || now - rt.lookedAt >= FLUSH_MS) {
      rt.noted = false;
      rt.lookedAt = now;
      await flush();
    }
  } catch (err) {
    console.error('[earn] could not write down what chat earned', err);
  }
  try {
    if (force || now >= rt.wagerNextAt) await checkWagers();
  } catch (err) {
    console.error('[earn] could not look at the wagers', err);
  }
}

rt.beat = () => void tick();
// A serverless host has no process for a timer to run in: there the requests are the clock.
if (!rt.timer && !serverless()) {
  rt.timer = setInterval(() => rt.beat?.(), BEAT_MS);
  // The timer must never be what keeps a stopping server alive.
  rt.timer.unref?.();
}

/* ---------------------------------------------------------------- handler */

async function report() {
  const [settings, , bot, day, run, chat] = await Promise.all([earnSettings(), isLive(), botStatus(), loadDay(), read<WagerRun>(RUN_TABLE, noRun()), chatStatus()]);
  const live = liveStatus();
  let owed = 0;
  for (const { amount } of Object.values(day.owed)) owed += amount;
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
      lastSub: day.lastSub,
      /** Whether !berries can be answered: the bot account's name, or null. */
      bot: bot.username,
      /** Wagers: whether Roobet can be read, how many players have a Roobet name on their account, and the month so far. */
      wager: { ready: Boolean(roobetToken()), linked: run.linked, paid: run.paid, checkedAt: run.at || null, error: run.error },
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
    if (body.action === 'wagers') await checkWagers(true);
    else if (body.action === 'pay') await flush(true);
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
