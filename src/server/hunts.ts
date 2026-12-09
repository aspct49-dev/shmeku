import 'server-only';

import { randomInt } from 'node:crypto';

import { formatCount, formatMoney } from '@/lib/format';
import { closestGuess, HUNT_STATUSES } from '@/lib/hunt';
import type { Bonus, Guess, Hunt, HuntStatus } from '@/lib/types';
import { logActivity } from './activity';
import { adjustBerries } from './berries';
import { onChat, parseCommand } from './chatbus';
import { amount, InputError, json, needPost, newId, signedIn, text, whole, type Handler } from './http';
import { sendChat } from './kick/bot';
import { slotIn, slotIndex, type SlotIndex } from './slots';
import { read, update } from './store';

/**
 * Bonus hunts. A hunt collects bonuses, then opens them one by one. While it
 * is collecting, signed-in viewers may guess its final balance; the guesses
 * lock when the opening starts, and when the hunt is finished the closest
 * guess wins the Berries on offer. Stored newest first in `hunts`.
 *
 *   POST /api/hunts/<id>/guess          { amount }   signed in, while collecting
 *   in chat: !guess 1250                the same, for the hunt taking guesses
 *   GET  /api/admin/hunts               { hunts }
 *   POST /api/admin/hunts               { name, startBalance, guessing, guessPrize }
 *   POST /api/admin/hunts/<id>          any of: name, startBalance, status, bonuses, guessing, guessPrize
 *   POST /api/admin/hunts/<id>/roll     while opening: chance picks which unopened bonus is next
 *   POST /api/admin/hunts/<id>/delete
 */

const TABLE = 'hunts';
const MAX_GUESSES = 5000;

export const allHunts = () => read<Hunt[]>(TABLE, []);

/** A bonus as sent, with the slot's provider and picture from the catalogue. */
function bonusFrom(raw: unknown, slots: SlotIndex): Bonus {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const game = text(r.game, 'Slot', 60);
  const art = slotIn(slots, game);
  return {
    id: typeof r.id === 'string' && /^[\w-]{1,40}$/.test(r.id) ? r.id : newId(4),
    game: art?.name ?? game,
    provider: art?.provider || text(r.provider, 'Provider', 40, false),
    image: art?.image ?? null,
    badge: text(r.badge, 'Badge', 24, false),
    bet: amount(r.bet, 'Bet size', 1_000_000),
    payout: r.payout === null || r.payout === undefined || r.payout === '' ? null : amount(r.payout, 'Payout'),
    note: text(r.note, 'Note', 80, false),
  };
}

function huntFrom(body: Record<string, unknown>, current: Hunt, slots: SlotIndex): Hunt {
  const status = HUNT_STATUSES.includes(body.status as HuntStatus) ? (body.status as HuntStatus) : current.status;
  const next: Hunt = {
    ...current,
    name: 'name' in body ? text(body.name, 'Name', 60) : current.name,
    startBalance: 'startBalance' in body ? amount(body.startBalance, 'Start balance') : current.startBalance,
    guessing: 'guessing' in body ? Boolean(body.guessing) : current.guessing,
    guessPrize: 'guessPrize' in body ? whole(body.guessPrize || 0, 'Prize', 0, 10_000_000) : current.guessPrize,
    bonuses: Array.isArray(body.bonuses) ? body.bonuses.slice(0, 300).map((b) => bonusFrom(b, slots)) : current.bonuses,
    status,
  };

  if (status === 'finished') {
    if (next.bonuses.length === 0) throw new InputError('Add the bonuses before finishing the hunt.');
    if (next.bonuses.some((b) => b.payout === null)) throw new InputError('Open every bonus before finishing the hunt.');
    next.finishedAt = current.finishedAt ?? Date.now();
    // A prize that has been paid is never moved to someone else.
    if (!next.winner?.paid) {
      const final = next.bonuses.reduce((sum, b) => sum + (b.payout ?? 0), 0);
      const best = next.guessing ? closestGuess(next.guesses, final) : null;
      next.winner = best ? { userId: best.userId, name: best.name, amount: best.amount, paid: 0 } : null;
    }
  } else {
    next.finishedAt = null;
    if (!next.winner?.paid) next.winner = null;
  }
  // A roll stands only while the hunt is being opened and the bonus it chose is still shut.
  next.upNext = status === 'opening' && next.bonuses.some((b) => b.id === next.upNext && b.payout === null) ? next.upNext : null;
  return next;
}

const takingGuesses = (h: Hunt) => h.guessing && h.status === 'collecting';
const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });

/**
 * Save a viewer's guess, replacing the one they had. `huntId` null is a guess
 * from chat: it goes to the hunt that is taking guesses, if there is one.
 * A viewer is the same person by Kick id or by Kick name, so a guess typed in
 * chat and one made on the site do not count twice.
 */
async function placeGuess(huntId: string | null, who: { userId: string; name: string; avatar: string | null }, value: number) {
  await update<Hunt[]>(
    TABLE,
    (list) => {
      const hunt = huntId ? list.find((h) => h.id === huntId) : list.find(takingGuesses);
      if (!hunt) throw new InputError(huntId ? 'That hunt no longer exists.' : 'No hunt is taking guesses right now.', 404);
      if (!takingGuesses(hunt)) throw new InputError('Guesses are closed for this hunt.', 409);
      const isMine = (g: Guess) => g.userId === who.userId || g.name.toLowerCase() === who.name.toLowerCase();
      const mine = hunt.guesses.find(isMine);
      if (!mine && hunt.guesses.length >= MAX_GUESSES) throw new InputError('This hunt has all the guesses it can hold.', 409);
      const guess: Guess = { userId: who.userId, name: who.name, avatar: who.avatar ?? mine?.avatar ?? null, amount: value, at: Date.now() };
      hunt.guesses = mine ? hunt.guesses.map((g) => (g === mine ? guess : g)) : [...hunt.guesses, guess];
      return list;
    },
    [],
  );
}

// "!guess 1250", "!guess $1,250.50". Wrong or late guesses are ignored without a word: chat is busy enough.
onChat('hunt-guess', async (msg) => {
  const cmd = parseCommand(msg.text);
  if (!cmd || cmd.command !== 'guess' || !cmd.rest) return;
  const typed = cmd.args[0].replace(/[$,]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(typed)) return;
  try {
    await placeGuess(null, { userId: `kick-${msg.kickId}`, name: msg.username.slice(0, 40), avatar: msg.avatar ?? null }, amount(typed, 'Your guess'));
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
  }
});

export const handleHunts: Handler = async (ctx) => {
  const { path, method, body } = ctx;

  let m = /^\/api\/hunts\/([\w-]+)\/guess$/.exec(path);
  if (m) {
    needPost(ctx);
    const user = signedIn(ctx);
    const value = amount(body.amount, 'Your guess');
    await placeGuess(m[1], { userId: user.id, name: user.kick.username, avatar: user.kick.avatar }, value);
    return json(200, { amount: value });
  }

  if (path === '/api/admin/hunts') {
    if (method === 'GET') return json(200, { hunts: await allHunts() });
    needPost(ctx);
    const hunt: Hunt = {
      id: newId(),
      number: 0,
      name: text(body.name, 'Name', 60),
      startBalance: amount(body.startBalance, 'Start balance'),
      status: 'collecting',
      bonuses: [],
      guessing: body.guessing !== false,
      guessPrize: whole(body.guessPrize || 0, 'Prize', 0, 10_000_000),
      guesses: [],
      winner: null,
      createdAt: Date.now(),
      finishedAt: null,
    };
    const hunts = await update<Hunt[]>(
      TABLE,
      (list) => {
        hunt.number = list.reduce((top, h) => Math.max(top, h.number), 0) + 1;
        return [hunt, ...list];
      },
      [],
    );
    logActivity(ctx.actor, `Started the hunt "${hunt.name}"`);
    if (hunt.guessing) {
      const prize = hunt.guessPrize > 0 ? ` Closest wins ${formatCount(hunt.guessPrize)} Berries.` : '';
      sendChat(`Guessing is open for ${hunt.name}! Type !guess and what you think the bonuses will pay in total, like !guess 1250.${prize}`);
    }
    return json(200, { hunt: hunts[0], hunts });
  }

  m = /^\/api\/admin\/hunts\/([\w-]+)(?:\/(delete|roll))?$/.exec(path);
  if (m) {
    needPost(ctx);
    const [, id, action] = m;
    const remove = action === 'delete';
    const slots = await slotIndex();
    let saved: Hunt | null = null;
    let before: HuntStatus | null = null;
    let pay: { name: string; berries: number } | null = null;
    let rolled: Bonus | null = null;
    const hunts = await update<Hunt[]>(
      TABLE,
      (list) => {
        const i = list.findIndex((h) => h.id === id);
        if (i < 0) throw new InputError('That hunt no longer exists.', 404);
        if (remove) {
          saved = list[i];
          return list.filter((_, j) => j !== i);
        }
        before = list[i].status;
        if (action === 'roll') {
          const h = list[i];
          if (h.status !== 'opening') throw new InputError('Switch the hunt to Opening before rolling for the next bonus.', 409);
          const shut = h.bonuses.filter((b) => b.payout === null);
          if (shut.length === 0) throw new InputError('Every bonus has been opened.');
          // Rolling again moves on from the bonus the last roll chose, when there is another to move to.
          const others = shut.filter((b) => b.id !== h.upNext);
          const from = others.length ? others : shut;
          rolled = from[randomInt(from.length)];
          list[i] = saved = { ...h, upNext: rolled.id };
          return list;
        }
        const next = huntFrom(body, list[i], slots);
        // Claim the prize inside the write, so two saves cannot both pay it.
        if (next.winner && next.winner.paid === 0 && next.guessPrize > 0) {
          next.winner.paid = next.guessPrize;
          pay = { name: next.winner.name, berries: next.guessPrize };
        }
        list[i] = saved = next;
        return list;
      },
      [],
    );
    const hunt = saved as unknown as Hunt;
    const prize = pay as { name: string; berries: number } | null;
    if (prize) {
      await adjustBerries(prize.name, prize.berries, { kind: 'hunt', reason: `Closest guess on "${hunt.name}"`, by: ctx.actor }).catch((err) =>
        console.error('[hunts] could not pay the guess prize', err),
      );
    }
    const chosen = rolled as Bonus | null;
    if (chosen) sendChat(`The roll picks bonus ${hunt.bonuses.findIndex((b) => b.id === chosen.id) + 1} of ${hunt.bonuses.length} in ${hunt.name}: ${chosen.game} is opened next.`);
    if (remove) logActivity(ctx.actor, `Deleted the hunt "${hunt.name}"`);
    else if (before !== hunt.status) {
      logActivity(ctx.actor, `Moved the hunt "${hunt.name}" to ${hunt.status}`);
      if (hunt.guessing && before === 'collecting' && hunt.status === 'opening') {
        sendChat(`Guesses are locked for ${hunt.name}: ${formatCount(hunt.guesses.length)} in. Good luck!`);
      } else if (hunt.status === 'finished') {
        const final = hunt.bonuses.reduce((sum, b) => sum + (b.payout ?? 0), 0);
        const w = hunt.winner;
        const closest = w ? ` Closest guess: @${w.name} with ${money(w.amount)}${w.paid > 0 ? `, winning ${formatCount(w.paid)} Berries` : ''}!` : '';
        sendChat(`${hunt.name} finished on ${money(final)}.${closest}`);
      }
    }
    return json(200, remove ? { hunts } : { hunt, hunts });
  }

  return null;
};
