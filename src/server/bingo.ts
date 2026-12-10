import 'server-only';

import { randomInt } from 'node:crypto';

import { BINGO_SIZE, findLine, sameViewer, squareMissed, squareWaiting, type Bingo, type BingoEntry, type BingoSquare } from '@/lib/bingo';
import { formatMult } from '@/lib/bracket';
import { formatCount } from '@/lib/format';
import { logActivity } from './activity';
import { adjustBerries } from './berries';
import { onChat, parseCommand } from './chatbus';
import { amount, InputError, json, needPost, newId, signedIn, text, whole, type Handler } from './http';
import { sendChat } from './kick/bot';
import { matchSlot, slotIndex } from './slots';
import { read, update } from './store';

/**
 * Slot bingo. Viewers enter with a slot; nine of them are drawn onto a 3×3
 * board and the streamer plays each square's slot. A bonus that reaches the
 * target multiplier makes the square paid; one that misses hands the square to
 * someone new from the pool. Three paid squares in a line is bingo.
 *
 *   in chat   !bingo sweet bonanza            enter the bingo that is running, or change your slot
 *   on site   POST /api/bingo/<id>/enter      { slot }   signed in
 *             POST /api/bingo/<id>/leave      step out of the pool
 *
 *   GET  /api/admin/bingo                     { bingos }
 *   POST /api/admin/bingo                     { name, squarePrize, linePrize, squareBerries, lineBerries, target }
 *   POST /api/admin/bingo/<id>                any of those six
 *   POST /api/admin/bingo/<id>/draw           nine entries, at random, onto the board
 *   POST /api/admin/bingo/<id>/fill           empty and missed squares take someone from the pool
 *   POST /api/admin/bingo/<id>/roll           roll again: chance picks a different waiting square to play next
 *   POST /api/admin/bingo/<id>/add            { name, slot }   an entry typed in by hand
 *   POST /api/admin/bingo/<id>/remove         { name }         out of the pool
 *   POST /api/admin/bingo/<id>/result         { square, bet, payout }   paid, or missed and replaced
 *   POST /api/admin/bingo/<id>/undo           { square }   take the last result on a square back
 *   POST /api/admin/bingo/<id>/replace        { square, name? }   someone from the pool takes it
 *   POST /api/admin/bingo/<id>/clear          { square }   empty it
 *   POST /api/admin/bingo/<id>/finish         end it: with the line if there is one, without if not
 *   POST /api/admin/bingo/<id>/reopen | delete
 *
 * status: open (taking entries, no board) → live (the board is drawn; entries
 * still go into the pool) → complete. One bingo is open or live at a time.
 *
 * The square played next is always chance's pick. Whenever a change to the
 * board leaves no pick standing (the board is drawn, the picked square gets
 * its result or a new holder), the next one is rolled there and then, and the
 * time of the roll is kept so the widget and the admin's board can play it out.
 *
 * Berries (`squareBerries`, `lineBerries`) are claimed inside the store write
 * and recorded on the square or the bingo, so a result that is undone and put
 * in again pays nobody twice. Nothing is ever taken back.
 *
 * Stored newest first in `bingos`.
 */

const TABLE = 'bingos';
const MAX_POOL = 2000;

export const allBingos = () => read<Bingo[]>(TABLE, []);

type Who = { userId: string | null; name: string; avatar: string | null };
type Picked = { slot: string; provider: string; image: string | null };

/** What a change sets off once it is safely written: Berries, chat lines, the activity log. */
type Effects = { pay: { name: string; berries: number; reason: string }[]; say: string[]; log: string[] };

const running = (b: Bingo) => b.status !== 'complete';
const berries = (n: number) => `${formatCount(n)} Berries`;
const multOf = (bet: number, payout: number) => formatMult(payout / bet);
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function listed(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The slot someone meant: the Roobet title closest to what they typed, else their words as typed. */
async function slotFor(typed: unknown): Promise<Picked> {
  const wanted = text(typed, 'The slot', 60);
  if (wanted.length < 2) throw new InputError('Name the slot you want played.');
  const found = matchSlot(await slotIndex(), wanted);
  return { slot: found?.name ?? wanted, provider: found?.provider ?? '', image: found?.image ?? null };
}

function targetFrom(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 1;
  const n = amount(raw, 'The target multiplier', 100_000);
  if (n <= 0) throw new InputError('The target multiplier must be more than 0. Use 1 for a bonus that pays its bet back.');
  return n;
}

/** The six things an admin types about a bingo. Anything not sent keeps its value. */
function withSettings(b: Bingo, body: Record<string, unknown>): Bingo {
  return {
    ...b,
    name: 'name' in body ? text(body.name, 'Name', 60) : b.name,
    squarePrize: 'squarePrize' in body ? text(body.squarePrize, 'The prize for a paid square', 60, false) : b.squarePrize,
    linePrize: 'linePrize' in body ? text(body.linePrize, 'The prize for the line', 60, false) : b.linePrize,
    squareBerries: 'squareBerries' in body ? whole(body.squareBerries || 0, 'Berries for a paid square', 0, 10_000_000) : b.squareBerries,
    lineBerries: 'lineBerries' in body ? whole(body.lineBerries || 0, 'Berries for the line', 0, 10_000_000) : b.lineBerries,
    target: 'target' in body ? targetFrom(body.target) : b.target,
  };
}

/** Everyone who has been part of this bingo: waiting, holding a square, or replaced on one. */
function counted(b: Bingo): Bingo {
  const names = new Set<string>();
  for (const e of b.pool) names.add(e.name.toLowerCase());
  for (const s of b.squares) {
    if (s.player) names.add(s.player.name.toLowerCase());
    for (const name of s.replaced) names.add(name.toLowerCase());
  }
  // A roll stands only while the square it chose is still waiting to be played.
  const rolled = b.squares.find((s) => s.index === b.upNext && squareWaiting(s));
  return { ...b, entered: names.size, upNext: rolled ? rolled.index : null };
}

/** Change one bingo and write it back; `fn` returns null to delete it. Then pay, speak and log. */
async function change(id: string, actor: string, fn: (bingo: Bingo, fx: Effects, list: Bingo[]) => Bingo | null): Promise<{ bingo: Bingo; bingos: Bingo[] }> {
  const fx: Effects = { pay: [], say: [], log: [] };
  let touched: Bingo | null = null;
  const bingos = await update<Bingo[]>(
    TABLE,
    (list) => {
      const i = list.findIndex((b) => b.id === id);
      if (i < 0) throw new InputError('That bingo no longer exists.', 404);
      const next = fn(list[i], fx, list);
      if (!next) {
        touched = list[i];
        return list.filter((_, j) => j !== i);
      }
      list[i] = touched = counted(next);
      return list;
    },
    [],
  );
  // The Berries were claimed in the write above, so each of these is paid once.
  for (const p of fx.pay) {
    await adjustBerries(p.name, p.berries, { kind: 'bingo', reason: p.reason, by: actor }).catch((err) =>
      console.error(`[bingo] could not pay ${p.berries} Berries to ${p.name}`, err),
    );
  }
  for (const line of fx.say) sendChat(line);
  for (const line of fx.log) logActivity(actor, line);
  return { bingo: touched as unknown as Bingo, bingos };
}

/* ---------------------------------------------------------------- entries */

/**
 * Put someone in the pool with a slot, or change the slot they are waiting
 * with. Whoever holds a square stays out of the pool until it misses.
 * `byHand` is an admin typing the entry in: it only changes the wording.
 */
function enter(b: Bingo, who: Who, picked: Picked, byHand = false): Bingo {
  if (!running(b)) throw new InputError('This bingo is over.', 409);
  if (b.squares.some((s) => s.player && sameViewer(s.player, who)))
    throw new InputError(byHand ? `${who.name} holds a square on the board already.` : 'You hold a square on the board. If it misses you can enter again.', 409);
  const mine = b.pool.find((e) => sameViewer(e, who));
  if (!mine && b.pool.length >= MAX_POOL) throw new InputError('The waiting list is full. Try again once a few squares have been played.', 409);
  const entry: BingoEntry = {
    userId: who.userId ?? mine?.userId ?? null,
    name: who.name,
    avatar: who.avatar ?? mine?.avatar ?? null,
    ...picked,
    at: mine?.at ?? Date.now(),
  };
  return { ...b, pool: mine ? b.pool.map((e) => (e === mine ? entry : e)) : [...b.pool, entry] };
}

/** Take someone out of the pool at random; null when nobody is waiting. */
function drawOne(b: Bingo): BingoEntry | null {
  if (b.pool.length === 0) return null;
  return b.pool.splice(randomInt(b.pool.length), 1)[0];
}

const emptySquare = (index: number): BingoSquare => ({ index, player: null, bet: null, payout: null, paid: false, replaced: [], paidOut: [], lastMiss: null });

/** Seat `next` on a square. Whoever was there goes into its history; a miss they left is kept so it can be undone. */
function seat(s: BingoSquare, next: BingoEntry | null) {
  const old = s.player;
  if (old) s.replaced.push(old.name);
  s.lastMiss = old && next && s.bet !== null && s.payout !== null && !s.paid ? { player: old, bet: s.bet, payout: s.payout } : null;
  s.player = next;
  s.bet = null;
  s.payout = null;
  s.paid = false;
}

/* --------------------------------------------------------------- Berries */

/** The square's Berries for its holder, unless they have had them for this square before. */
function claimSquare(b: Bingo, s: BingoSquare, fx: Effects) {
  const holder = s.player;
  if (!holder || b.squareBerries <= 0) return;
  const paid = s.paidOut ?? [];
  if (paid.some((p) => sameName(p.name, holder.name))) return;
  s.paidOut = [...paid, { name: holder.name, berries: b.squareBerries }];
  fx.pay.push({ name: holder.name, berries: b.squareBerries, reason: `Paid square in "${b.name}"` });
}

/** The line's Berries for each of its three holders, unless they have had them for this bingo before. */
function claimLine(b: Bingo, fx: Effects) {
  if (!b.line || b.lineBerries <= 0) return;
  const paid = [...(b.linePaidOut ?? [])];
  for (const i of b.line) {
    const holder = b.squares[i]?.player;
    if (!holder || paid.some((p) => sameName(p.name, holder.name))) continue;
    paid.push({ name: holder.name, berries: b.lineBerries });
    fx.pay.push({ name: holder.name, berries: b.lineBerries, reason: `Bingo line in "${b.name}"` });
  }
  b.linePaidOut = paid;
}

/** End the bingo, with the line when there is one. */
function complete(b: Bingo, fx: Effects) {
  b.line = findLine(b.squares);
  b.status = 'complete';
  b.completedAt = Date.now();
  if (!b.line) {
    fx.say.push(`${b.name} is over with no line this time. Thanks for playing!`);
    fx.log.push(`Ended the bingo "${b.name}" without a line`);
    return;
  }
  claimLine(b, fx);
  const names = b.line.map((i) => b.squares[i].player?.name ?? '').filter(Boolean);
  const prize = [b.linePrize, b.lineBerries > 0 ? `${berries(b.lineBerries)} each` : ''].filter(Boolean).join(' and ');
  fx.say.push(`BINGO! ${listed(names.map((n) => `@${n}`))} complete the line in ${b.name}.${prize ? ` They win ${prize}.` : ''}`);
  fx.log.push(`Bingo in "${b.name}": ${listed(names)} completed the line`);
}

/* ------------------------------------------------------------------- rolls */

/** The actions that change the board, after which a square must stand picked. */
const BOARD_ACTIONS = new Set(['draw', 'fill', 'result', 'undo', 'replace', 'clear', 'reopen']);

/**
 * Chance picks which waiting square is played next, and the time of it is kept
 * so the roll can be played out on screen. `not` is the square to move on from
 * when rolling again. False when no square is waiting.
 */
function rollNext(b: Bingo, fx: Effects, not: number | null = null): boolean {
  const waiting = b.squares.filter(squareWaiting);
  if (waiting.length === 0) return false;
  const others = waiting.filter((s) => s.index !== not);
  const from = others.length ? others : waiting;
  const chosen = from[randomInt(from.length)];
  b.upNext = chosen.index;
  b.rolledAt = Date.now();
  const whose = `@${chosen.player?.name}'s ${chosen.player?.slot}`;
  // With one square waiting there was nothing to roll for.
  fx.say.push(
    waiting.length > 1
      ? `The roll lands on square ${chosen.index + 1} in ${b.name}: ${whose} is up next.`
      : `Up next in ${b.name}: ${whose}, on square ${chosen.index + 1}.`,
  );
  return true;
}

/* ------------------------------------------------------------------- chat */

// "!bingo sweet bonanza" enters the bingo that is running with the closest
// Roobet title, or changes the slot of someone already waiting. Anything that
// cannot be done (no bingo, a full pool, a square already held) is ignored
// without a word: chat is busy enough.
onChat('bingo', async (msg) => {
  const cmd = parseCommand(msg.text);
  if (!cmd || cmd.command !== 'bingo' || cmd.rest.length < 2) return;
  const current = (await allBingos()).find(running);
  if (!current) return;
  try {
    const picked = await slotFor(cmd.rest.slice(0, 60));
    const who = { userId: `kick-${msg.kickId}`, name: msg.username.slice(0, 40), avatar: msg.avatar ?? null };
    await change(current.id, 'chat', (b) => enter(b, who, picked));
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
  }
});

/* --------------------------------------------------------------- handlers */

function squareAt(b: Bingo, raw: unknown): BingoSquare {
  const s = typeof raw === 'number' || (typeof raw === 'string' && raw !== '') ? b.squares.find((x) => x.index === Number(raw)) : undefined;
  if (!s) throw new InputError(b.squares.length ? 'Pick one of the nine squares.' : 'Draw the board first.');
  return s;
}

function needLive(b: Bingo) {
  if (b.status === 'open') throw new InputError('Draw the board first.', 409);
  if (b.status === 'complete') throw new InputError('This bingo is over. Reopen it to change the board.', 409);
}

export const handleBingo: Handler = async (ctx) => {
  const { path, method, body } = ctx;

  let m = /^\/api\/bingo\/([\w-]+)\/(enter|leave)$/.exec(path);
  if (m) {
    needPost(ctx);
    const user = signedIn(ctx);
    const [, id, action] = m;
    const who = { userId: user.id, name: user.kick.username, avatar: user.kick.avatar };
    if (action === 'enter') {
      const picked = await slotFor(body.slot);
      await change(id, who.name, (b) => enter(b, who, picked));
      return json(200, { ok: true, slot: picked.slot });
    }
    await change(id, who.name, (b) => ({ ...b, pool: b.pool.filter((e) => !sameViewer(e, who)) }));
    return json(200, { ok: true });
  }

  if (path === '/api/admin/bingo') {
    if (method === 'GET') return json(200, { bingos: await allBingos() });
    needPost(ctx);
    const bingo = withSettings(
      {
        id: newId(),
        number: 0,
        name: '',
        squarePrize: '',
        linePrize: '',
        squareBerries: 0,
        lineBerries: 0,
        target: 1,
        status: 'open',
        pool: [],
        squares: [],
        line: null,
        entered: 0,
        createdAt: Date.now(),
        completedAt: null,
        linePaidOut: [],
      },
      { name: '', squarePrize: '', linePrize: '', squareBerries: 0, lineBerries: 0, target: 1, ...body },
    );
    const bingos = await update<Bingo[]>(
      TABLE,
      (list) => {
        const other = list.find(running);
        if (other) throw new InputError(`"${other.name}" is still running. End it or delete it before starting another.`, 409);
        bingo.number = list.reduce((top, b) => Math.max(top, b.number), 0) + 1;
        return [bingo, ...list];
      },
      [],
    );
    logActivity(ctx.actor, `Opened the bingo "${bingo.name}"`);
    const prizes = [
      [bingo.squarePrize, bingo.squareBerries > 0 ? berries(bingo.squareBerries) : ''].filter(Boolean).join(' and '),
      [bingo.linePrize, bingo.lineBerries > 0 ? `${berries(bingo.lineBerries)} each` : ''].filter(Boolean).join(' and '),
    ];
    sendChat(
      `Entries are open for ${bingo.name}! Type !bingo and the slot you want played, like !bingo Sweet Bonanza.` +
        (prizes[0] ? ` A paid square wins ${prizes[0]}.` : '') +
        (prizes[1] ? ` Three in a row wins ${prizes[1]}.` : ''),
    );
    return json(200, { bingo: bingos[0], bingos });
  }

  m = /^\/api\/admin\/bingo\/([\w-]+)(?:\/(draw|fill|roll|add|remove|result|undo|replace|clear|finish|reopen|delete))?$/.exec(path);
  if (!m) return null;
  needPost(ctx);
  const [, id, action] = m;
  // The catalogue is read before the write, which must not wait on a file.
  const picked = action === 'add' ? await slotFor(body.slot) : null;

  const act = (b: Bingo, fx: Effects, list: Bingo[]): Bingo | null => {
    if (action === 'delete') {
      fx.log.push(`Deleted the bingo "${b.name}"`);
      return null;
    }

    if (!action) return withSettings(b, body);

    if (action === 'add') return enter(b, { userId: null, name: text(body.name, 'Who it is for', 40), avatar: null }, picked as Picked, true);

    if (action === 'remove') {
      if (typeof body.name !== 'string') throw new InputError('Name the entry to remove.');
      const gone = body.name;
      return { ...b, pool: b.pool.filter((e) => !sameName(e.name, gone)) };
    }

    if (action === 'draw') {
      if (b.status === 'complete') throw new InputError('This bingo is over. Reopen it to draw a board.', 409);
      // A board that has paid Berries keeps its squares, and with them the record of who was paid.
      if (b.squares.some((s) => s.paid || s.payout !== null || s.replaced.length > 0 || (s.paidOut?.length ?? 0) > 0))
        throw new InputError('This board is already being played. Fill its empty squares or replace a square instead.', 409);
      // Drawing again before anything is played: everyone goes back into the pool first.
      const holders = b.squares.flatMap((s) => (s.player ? [s.player] : []));
      b.pool = [...holders, ...b.pool].sort((x, y) => x.at - y.at);
      if (b.pool.length === 0) throw new InputError('Nobody has entered yet. Viewers enter with !bingo and a slot in chat, or you can add an entry by hand.');
      const waiting = b.pool.length;
      b.squares = Array.from({ length: BINGO_SIZE }, (_, i) => ({ ...emptySquare(i), player: drawOne(b) }));
      b.status = 'live';
      b.line = null;
      b.upNext = null;
      const drawn = b.squares.flatMap((s) => (s.player ? [`@${s.player.name}`] : []));
      fx.say.push(`The board for ${b.name} is drawn! On it: ${drawn.join(', ')}. Not on it? Type !bingo and a slot to wait for a square.`);
      fx.log.push(`Drew the board for "${b.name}" from ${waiting} ${waiting === 1 ? 'entry' : 'entries'}`);
      return b;
    }

    if (action === 'finish') {
      if (b.status === 'complete') throw new InputError('This bingo is already over.', 409);
      complete(b, fx);
      return b;
    }

    if (action === 'reopen') {
      if (b.status !== 'complete') throw new InputError('This bingo is still running.', 409);
      const other = list.find((o) => o.id !== b.id && running(o));
      if (other) throw new InputError(`"${other.name}" is running. End it before reopening this one.`, 409);
      fx.log.push(`Reopened the bingo "${b.name}"`);
      return { ...b, status: b.squares.length ? ('live' as const) : ('open' as const), line: null, completedAt: null };
    }

    needLive(b);

    if (action === 'fill') {
      const open = b.squares.filter((s) => !s.player || squareMissed(s));
      if (open.length === 0) throw new InputError('Every square has a player.');
      if (b.pool.length === 0) throw new InputError('Nobody is waiting for a square.');
      const seated: string[] = [];
      for (const s of open) {
        const next = drawOne(b);
        if (!next) break;
        seat(s, next);
        seated.push(`@${next.name} (${next.slot})`);
      }
      fx.say.push(`New on the board in ${b.name}: ${seated.join(', ')}.`);
      return b;
    }

    if (action === 'roll') {
      // Rolling again moves on from the square the last roll chose, when there is another to move to.
      if (!rollNext(b, fx, b.upNext ?? null)) throw new InputError('No square is waiting to be played. Fill the empty squares first.');
      return b;
    }

    const s = squareAt(b, body.square);
    const place = `square ${s.index + 1}`;
    // Whatever happens to a square from here on, a roll that chose it has been used.
    if (b.upNext === s.index) b.upNext = null;

    if (action === 'result') {
      const holder = s.player;
      if (!holder) throw new InputError('That square is empty. Fill it from the pool first.');
      if (s.payout !== null) throw new InputError('That square already has a result. Undo it first.');
      const blank = (raw: unknown) => raw === undefined || raw === null || raw === '';
      if (blank(body.bet)) throw new InputError('Enter the bet for this bonus first.');
      if (blank(body.payout)) throw new InputError('Enter what the bonus paid. Type 0 if it paid nothing.');
      const bet = amount(body.bet, 'The bet', 1_000_000);
      if (bet <= 0) throw new InputError('The bet must be more than 0.');
      const payout = amount(body.payout, 'The payout');
      const hit = multOf(bet, payout);

      // To the cent, so 99.99x never passes for 100x and a rounding hair never fails it.
      if (payout + 1e-9 >= b.target * bet) {
        s.bet = bet;
        s.payout = payout;
        s.paid = true;
        s.lastMiss = null;
        const owed = fx.pay.length;
        claimSquare(b, s, fx);
        // Berries are only mentioned when this result is the one that paid them.
        const got = fx.pay.length > owed;
        const prize = [b.squarePrize, got ? berries(b.squareBerries) : ''].filter(Boolean).join(' and ');
        fx.say.push(`@${holder.name}'s square is paid: ${holder.slot} hit ${hit}!${prize ? ` That wins ${prize}.` : ''}`);
        fx.log.push(`Paid ${place} in "${b.name}": ${holder.name} on ${holder.slot}, ${hit}`);
        if (findLine(b.squares)) complete(b, fx);
        return b;
      }

      const needed = formatMult(b.target);
      const next = drawOne(b);
      if (next) {
        s.bet = bet;
        s.payout = payout;
        seat(s, next);
        fx.say.push(`@${holder.name} missed on ${holder.slot}: ${hit}, and it needed ${needed}. @${next.name} takes the square with ${next.slot}. @${holder.name} can enter again.`);
      } else {
        // Nobody to take it: the square keeps showing the miss until someone enters.
        s.bet = bet;
        s.payout = payout;
        s.paid = false;
        s.lastMiss = null;
        fx.say.push(`@${holder.name} missed on ${holder.slot}: ${hit}, and it needed ${needed}. Nobody is waiting for the square: type !bingo and a slot to take it.`);
      }
      return b;
    }

    if (action === 'undo') {
      if (s.payout !== null) {
        // The holder's own result, paid or missed. Berries already paid stay paid.
        s.bet = null;
        s.payout = null;
        s.paid = false;
        return b;
      }
      const miss = s.lastMiss;
      if (!miss) throw new InputError('There is nothing to undo on that square.');
      // The miss that brought the holder in: the player it replaced comes back, the newcomer waits again.
      const back = miss.player;
      if (b.squares.some((o) => o !== s && o.player && sameViewer(o.player, back)))
        throw new InputError(`${back.name} holds another square now, so that miss cannot be undone.`, 409);
      b.pool = b.pool.filter((e) => !sameViewer(e, back));
      if (s.player) b.pool = [s.player, ...b.pool].sort((x, y) => x.at - y.at);
      if (s.replaced.length && sameName(s.replaced[s.replaced.length - 1], back.name)) s.replaced.pop();
      s.player = back;
      s.lastMiss = null;
      return b;
    }

    if (s.paid) throw new InputError('A paid square stays with its player. Undo the result first.', 409);

    if (action === 'clear') {
      if (!s.player) throw new InputError('That square is already empty.');
      seat(s, null);
      return b;
    }

    // replace: someone from the pool takes the square, a named entry or one at random.
    let next: BingoEntry | null;
    if (typeof body.name === 'string' && body.name) {
      const wanted = body.name;
      const i = b.pool.findIndex((e) => sameName(e.name, wanted));
      if (i < 0) throw new InputError(`${wanted} is not waiting for a square.`);
      next = b.pool.splice(i, 1)[0];
    } else next = drawOne(b);
    if (!next) throw new InputError('Nobody is waiting for a square. Add an entry first, or wait for chat.');
    const old = s.player;
    seat(s, next);
    fx.say.push(old ? `@${next.name} takes @${old.name}'s square in ${b.name} with ${next.slot}.` : `@${next.name} takes a square in ${b.name} with ${next.slot}.`);
    return b;
  };

  const result = await change(id, ctx.actor, (b, fx, list) => {
    const next = act(b, fx, list);
    // No pick left standing on a board still being played: chance makes the next one now.
    if (next && action && BOARD_ACTIONS.has(action) && next.status === 'live' && !next.squares.some((s) => s.index === next.upNext && squareWaiting(s))) rollNext(next, fx);
    return next;
  });

  return json(200, action === 'delete' ? { bingos: result.bingos } : result);
};
