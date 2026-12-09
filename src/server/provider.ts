import 'server-only';

import { randomInt } from 'node:crypto';

import { formatMult } from '@/lib/bracket';
import { formatCount } from '@/lib/format';
import {
  championOf,
  crewsWaiting,
  finalOf,
  leaders,
  membersToPlay,
  ROUND_NAMES,
  roundDone,
  roundOf,
  roundPlayed,
  sameViewer,
  semisOf,
  takingEntries,
  teamScore,
  winnerOf,
  type ProviderBattle,
  type ProviderEntry,
  type ProviderRound,
  type ProviderTeam,
  type RoundId,
} from '@/lib/provider';
import { logActivity } from './activity';
import { adjustBerries } from './berries';
import { onChat, parseCommand } from './chatbus';
import { amount, InputError, json, needPost, newId, signedIn, text, whole, type Handler } from './http';
import { sendChat } from './kick/bot';
import { matchSlot, slotIndex } from './slots';
import { read, update } from './store';

/**
 * Provider battles. Viewers enter with a slot and are grouped by the slot's
 * provider. A semi-final draws a few providers that have enough players and a
 * crew from each; every member's slot gets one bonus and the crew with the
 * highest combined multiplier goes to the final. A second semi-final finds
 * who they face, and the final is the same players on the same slots again.
 *
 *   in chat   !crew sweet bonanza               enter the battle that is running, or change your slot
 *   on site   POST /api/provider/<id>/enter     { slot }   signed in
 *             POST /api/provider/<id>/leave     step out of the pool
 *
 *   GET  /api/admin/provider                    { battles }
 *   POST /api/admin/provider                    { name, prize, berries, teamSize, maxTeams }
 *   POST /api/admin/provider/<id>               any of those five (teamSize only before a draw)
 *   POST /api/admin/provider/<id>/add           { name, slot }   an entry typed in by hand
 *   POST /api/admin/provider/<id>/remove        { name }         out of the pool
 *   POST /api/admin/provider/<id>/draw          draw the next semi-final, two at most
 *   POST /api/admin/provider/<id>/final         the two semi-final winners meet, results cleared
 *   POST /api/admin/provider/<id>/cancel        { round }   take back the newest round while nothing in it is played
 *   POST /api/admin/provider/<id>/roll          { round }   chance picks whose bonus is played next
 *   POST /api/admin/provider/<id>/result        { round, team, member, bet, payout }
 *   POST /api/admin/provider/<id>/undo          { round, team, member }
 *   POST /api/admin/provider/<id>/pick          { round, team }   choose between crews level on everything
 *   POST /api/admin/provider/<id>/finish        end it: the final's winner, or the only semi-final's
 *   POST /api/admin/provider/<id>/reopen | delete
 *
 * status: open (taking entries) → live (a semi-final is drawn) → complete. One
 * battle is open or live at a time. Entries are taken until the second
 * semi-final is drawn.
 *
 * A slot has to be in the slot catalogue: the provider comes from it, so a
 * title that is not there cannot be entered. The winning crew's Berries are
 * claimed inside the store write and recorded on the battle, once per person.
 *
 * Stored newest first in `providerBattles`.
 */

const TABLE = 'providerBattles';
const MAX_POOL = 2000;

export const allProviderBattles = () => read<ProviderBattle[]>(TABLE, []);

type Who = { userId: string | null; name: string; avatar: string | null };
type Picked = { slot: string; provider: string; image: string | null };

/** What a change sets off once it is safely written: Berries, chat lines, the activity log. */
type Effects = { pay: { name: string; berries: number; reason: string }[]; say: string[]; log: string[] };

const running = (b: ProviderBattle) => b.status !== 'complete';
const berries = (n: number) => `${formatCount(n)} Berries`;
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function listed(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The catalogue's slot closest to what was typed. No match is an error: without a slot there is no provider. */
async function slotFor(typed: unknown): Promise<Picked> {
  const wanted = text(typed, 'The slot', 60);
  if (wanted.length < 2) throw new InputError('Name the slot you want played.');
  const found = matchSlot(await slotIndex(), wanted);
  if (!found?.provider) throw new InputError(`"${wanted}" is not in the slot list. Check the spelling, or pick the slot from the list: your crew is set by its provider.`);
  return { slot: found.name, provider: found.provider, image: found.image };
}

/** The five things an admin types about a battle. Anything not sent keeps its value. */
function withSettings(b: ProviderBattle, body: Record<string, unknown>): ProviderBattle {
  const next = {
    ...b,
    name: 'name' in body ? text(body.name, 'Name', 60) : b.name,
    prize: 'prize' in body ? text(body.prize, 'The prize', 60, false) : b.prize,
    berries: 'berries' in body ? whole(body.berries || 0, 'Berries for each winner', 0, 10_000_000) : b.berries,
    teamSize: 'teamSize' in body ? whole(body.teamSize, 'Players on a crew', 1, 5) : b.teamSize,
    maxTeams: 'maxTeams' in body ? whole(body.maxTeams, 'Crews in a semi-final', 2, 4) : b.maxTeams,
  };
  if (next.teamSize !== b.teamSize && b.rounds.length > 0) throw new InputError('The crew size is fixed once a semi-final is drawn. Take the semi-final back to change it.', 409);
  return next;
}

/** Everyone who is part of this battle: waiting, or on a crew. */
function counted(b: ProviderBattle): ProviderBattle {
  const names = new Set<string>();
  for (const e of b.pool) names.add(e.name.toLowerCase());
  for (const r of b.rounds) for (const t of r.teams) for (const m of t.members) names.add(m.name.toLowerCase());
  return { ...b, entered: names.size };
}

/**
 * Bring every round's winner in line with its results: decided when all of
 * them are in and one crew leads, open again when one is taken back. A winner
 * an admin picked stands while the crews it was picked from are still level.
 */
function settle(b: ProviderBattle) {
  for (const r of b.rounds) {
    const top = leaders(r);
    if (top.length === 1) {
      r.winner = top[0];
      r.picked = false;
    } else if (!(r.picked && r.winner !== null && top.includes(r.winner))) {
      r.winner = null;
      r.picked = false;
    }
  }
}

/** Change one battle and write it back; `fn` returns null to delete it. Then pay, speak and log. */
async function change(
  id: string,
  actor: string,
  fn: (battle: ProviderBattle, fx: Effects, list: ProviderBattle[]) => ProviderBattle | null,
): Promise<{ battle: ProviderBattle; battles: ProviderBattle[] }> {
  const fx: Effects = { pay: [], say: [], log: [] };
  let touched: ProviderBattle | null = null;
  const battles = await update<ProviderBattle[]>(
    TABLE,
    (list) => {
      const i = list.findIndex((b) => b.id === id);
      if (i < 0) throw new InputError('That battle no longer exists.', 404);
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
    await adjustBerries(p.name, p.berries, { kind: 'provider', reason: p.reason, by: actor }).catch((err) =>
      console.error(`[provider] could not pay ${p.berries} Berries to ${p.name}`, err),
    );
  }
  for (const line of fx.say) sendChat(line);
  for (const line of fx.log) logActivity(actor, line);
  return { battle: touched as unknown as ProviderBattle, battles };
}

/* ---------------------------------------------------------------- entries */

const onACrew = (b: ProviderBattle, who: Who) => b.rounds.some((r) => r.teams.some((t) => t.members.some((m) => sameViewer(m, who))));

/**
 * Put someone in the pool with a slot, or change the slot they are waiting
 * with (which may move them to another provider). `byHand` is an admin typing
 * the entry in: it only changes the wording.
 */
function enter(b: ProviderBattle, who: Who, picked: Picked, byHand = false): ProviderBattle {
  if (!running(b)) throw new InputError('This battle is over.', 409);
  if (onACrew(b, who)) throw new InputError(byHand ? `${who.name} is on a crew already.` : 'You are on a crew already. Good luck out there.', 409);
  if (!takingEntries(b)) throw new InputError('Entries are closed: both semi-finals are drawn.', 409);
  const mine = b.pool.find((e) => sameViewer(e, who));
  if (!mine && b.pool.length >= MAX_POOL) throw new InputError('The pool is full. Try again after the next draw.', 409);
  const entry: ProviderEntry = {
    userId: who.userId ?? mine?.userId ?? null,
    name: who.name,
    avatar: who.avatar ?? mine?.avatar ?? null,
    ...picked,
    at: mine?.at ?? Date.now(),
  };
  return { ...b, pool: mine ? b.pool.map((e) => (e === mine ? entry : e)) : [...b.pool, entry] };
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const crewLine = (t: ProviderTeam) => `${t.provider} (${t.members.map((m) => `@${m.name}`).join(', ')})`;

/**
 * Draw the next semi-final: up to `maxTeams` providers that have `teamSize`
 * players waiting, and that many players from each, all at random. A provider
 * from the first semi-final sits the second one out while two others can sail.
 */
function drawSemi(b: ProviderBattle, fx: Effects) {
  if (!running(b)) throw new InputError('This battle is over. Reopen it to draw a semi-final.', 409);
  if (finalOf(b)) throw new InputError('The final has started. No more semi-finals can be drawn.', 409);
  const semis = semisOf(b);
  if (semis.length >= 2) throw new InputError('Both semi-finals are drawn already.', 409);

  const crews = crewsWaiting(b.pool);
  const ready = crews.filter((c) => c.entries.length >= b.teamSize);
  if (ready.length < 2) {
    const tally = crews
      .slice(0, 8)
      .map((c) => `${c.provider} ${c.entries.length}`)
      .join(', ');
    const need = `A semi-final needs at least two providers with ${plural(b.teamSize, 'player', 'players')} waiting each.`;
    throw new InputError(crews.length ? `${need} Waiting now: ${tally}${crews.length > 8 ? ', and others with fewer' : ''}.` : `${need} Nobody is waiting yet.`, 409);
  }
  const played = new Set(semis.flatMap((r) => r.teams.map((t) => t.provider)));
  const fresh = ready.filter((c) => !played.has(c.provider));
  const teams: ProviderTeam[] = shuffled(fresh.length >= 2 ? fresh : ready)
    .slice(0, b.maxTeams)
    .map((c) => ({ provider: c.provider, members: shuffled(c.entries).slice(0, b.teamSize).map((e) => ({ ...e, bet: null, payout: null })) }));

  const drawn = teams.flatMap((t) => t.members);
  b.pool = b.pool.filter((e) => !drawn.some((m) => sameViewer(m, e)));
  const round: ProviderRound = { id: semis.length === 0 ? 'semi1' : 'semi2', teams, winner: null, picked: false };
  b.rounds = [...b.rounds, round];
  b.status = 'live';
  const title = ROUND_NAMES[round.id];
  fx.say.push(`${title} of ${b.name} is drawn: ${teams.map(crewLine).join(' against ')}. Every slot gets one bonus, and the highest combined multiplier goes to the final.`);
  fx.log.push(`Drew ${title.toLowerCase()} of "${b.name}": ${listed(teams.map((t) => t.provider))}`);
}

/* ------------------------------------------------------ winners and Berries */

/** End the battle, with `champion` as its winner when there is one. */
function complete(b: ProviderBattle, champion: ProviderBattle['champion'], fx: Effects) {
  b.champion = champion;
  b.status = 'complete';
  b.completedAt = Date.now();
  const crew = championOf(b);
  if (!crew) {
    b.champion = null;
    fx.say.push(`${b.name} is over without a winner this time. Thanks for sailing!`);
    fx.log.push(`Ended the provider battle "${b.name}" without a winner`);
    return;
  }
  // Each member's Berries, unless they have had them for this battle before.
  if (b.berries > 0) {
    const paid = [...(b.paidOut ?? [])];
    for (const m of crew.members) {
      if (paid.some((p) => sameName(p.name, m.name))) continue;
      paid.push({ name: m.name, berries: b.berries });
      fx.pay.push({ name: m.name, berries: b.berries, reason: `Winning crew in "${b.name}"` });
    }
    b.paidOut = paid;
  }
  const prize = [b.prize, b.berries > 0 ? `${berries(b.berries)} each` : ''].filter(Boolean).join(' and ');
  fx.say.push(`${crew.provider} win ${b.name} with ${formatMult(teamScore(crew))} combined! ${listed(crew.members.map((m) => `@${m.name}`))} ${prize ? `take ${prize}` : 'take the glory'}.`);
  fx.log.push(`${crew.provider} won the provider battle "${b.name}": ${listed(crew.members.map((m) => m.name))}`);
}

/** After a result or a pick: say what was just decided, and end the battle when it was the final. */
function announce(b: ProviderBattle, round: ProviderRound, was: number | null, fx: Effects) {
  const title = ROUND_NAMES[round.id];
  if (round.winner === null) {
    if (roundDone(round) && leaders(round).length > 1) {
      const tied = leaders(round).map((i) => round.teams[i]);
      fx.say.push(`${title} of ${b.name} is level: ${listed(tied.map((t) => t.provider))} on ${formatMult(teamScore(tied[0]))} each, best bonus included. The captain picks who wins it.`);
    }
    return;
  }
  if (was === round.winner) return;
  const crew = round.teams[round.winner];
  if (round.id === 'final') return complete(b, { round: 'final', team: round.winner }, fx);
  const others = semisOf(b).length === 2 ? '' : ' A second semi-final decides who they face.';
  fx.say.push(`${crew.provider} win ${title.toLowerCase()} of ${b.name} with ${formatMult(teamScore(crew))} combined and go to the final.${others}`);
  fx.log.push(`${crew.provider} won ${title.toLowerCase()} of "${b.name}" with ${formatMult(teamScore(crew))}`);
}

/* ------------------------------------------------------------------- chat */

// "!crew sweet bonanza" enters the battle that is running with the closest
// Roobet title, or changes the slot of someone already waiting. A slot that is
// not in the catalogue, a closed pool or a viewer already on a crew is ignored
// without a word: chat is busy enough.
onChat('provider', async (msg) => {
  const cmd = parseCommand(msg.text);
  if (!cmd || cmd.command !== 'crew' || cmd.rest.length < 2) return;
  const current = (await allProviderBattles()).find(running);
  if (!current || !takingEntries(current)) return;
  try {
    const picked = await slotFor(cmd.rest.slice(0, 60));
    const who = { userId: `kick-${msg.kickId}`, name: msg.username.slice(0, 40), avatar: msg.avatar ?? null };
    await change(current.id, 'chat', (b) => enter(b, who, picked));
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
  }
});

/* --------------------------------------------------------------- handlers */

const ROUND_IDS: RoundId[] = ['semi1', 'semi2', 'final'];

function roundAt(b: ProviderBattle, raw: unknown): ProviderRound {
  const round = ROUND_IDS.includes(raw as RoundId) ? roundOf(b, raw as RoundId) : null;
  if (!round) throw new InputError('That round has not been drawn.', 404);
  return round;
}

function teamAt(round: ProviderRound, raw: unknown): number {
  const i = typeof raw === 'number' ? raw : -1;
  if (!Number.isInteger(i) || !round.teams[i]) throw new InputError('Pick one of the crews in that round.');
  return i;
}

function needLive(b: ProviderBattle) {
  if (b.status === 'complete') throw new InputError('This battle is over. Reopen it to change a result.', 409);
}

/** A semi-final feeds the final: its results stand while the final exists. */
function needUnlocked(b: ProviderBattle, round: ProviderRound) {
  if (round.id !== 'final' && finalOf(b)) throw new InputError('The final is built on this semi-final. Take the final back before changing it.', 409);
}

export const handleProvider: Handler = async (ctx) => {
  const { path, method, body } = ctx;

  let m = /^\/api\/provider\/([\w-]+)\/(enter|leave)$/.exec(path);
  if (m) {
    needPost(ctx);
    const user = signedIn(ctx);
    const [, id, action] = m;
    const who = { userId: user.id, name: user.kick.username, avatar: user.kick.avatar };
    if (action === 'enter') {
      const picked = await slotFor(body.slot);
      await change(id, who.name, (b) => enter(b, who, picked));
      return json(200, { ok: true, slot: picked.slot, provider: picked.provider });
    }
    await change(id, who.name, (b) => ({ ...b, pool: b.pool.filter((e) => !sameViewer(e, who)) }));
    return json(200, { ok: true });
  }

  if (path === '/api/admin/provider') {
    if (method === 'GET') return json(200, { battles: await allProviderBattles() });
    needPost(ctx);
    const battle = withSettings(
      {
        id: newId(),
        number: 0,
        name: '',
        prize: '',
        berries: 0,
        teamSize: 3,
        maxTeams: 3,
        status: 'open',
        pool: [],
        rounds: [],
        champion: null,
        entered: 0,
        createdAt: Date.now(),
        completedAt: null,
        paidOut: [],
      },
      { name: '', prize: '', berries: 0, ...body },
    );
    const battles = await update<ProviderBattle[]>(
      TABLE,
      (list) => {
        const other = list.find(running);
        if (other) throw new InputError(`"${other.name}" is still running. End it or delete it before starting another.`, 409);
        battle.number = list.reduce((top, b) => Math.max(top, b.number), 0) + 1;
        return [battle, ...list];
      },
      [],
    );
    logActivity(ctx.actor, `Opened the provider battle "${battle.name}"`);
    const prize = [battle.prize, battle.berries > 0 ? `${berries(battle.berries)} each` : ''].filter(Boolean).join(' and ');
    sendChat(
      `Entries are open for ${battle.name}! Type !crew and a slot, like !crew Sweet Bonanza. You sail with everyone who picks the same provider, ${plural(battle.teamSize, 'player', 'players')} to a crew.` +
        (prize ? ` The winning crew takes ${prize}.` : ''),
    );
    return json(200, { battle: battles[0], battles });
  }

  m = /^\/api\/admin\/provider\/([\w-]+)(?:\/(add|remove|draw|final|cancel|roll|result|undo|pick|finish|reopen|delete))?$/.exec(path);
  if (!m) return null;
  needPost(ctx);
  const [, id, action] = m;
  // The catalogue is read before the write, which must not wait on a file.
  const picked = action === 'add' ? await slotFor(body.slot) : null;

  const result = await change(id, ctx.actor, (b, fx, list) => {
    if (action === 'delete') {
      fx.log.push(`Deleted the provider battle "${b.name}"`);
      return null;
    }

    if (!action) return withSettings(b, body);

    if (action === 'add') return enter(b, { userId: null, name: text(body.name, 'Who it is for', 40), avatar: null }, picked as Picked, true);

    if (action === 'remove') {
      if (typeof body.name !== 'string') throw new InputError('Name the entry to remove.');
      const gone = body.name;
      return { ...b, pool: b.pool.filter((e) => !sameName(e.name, gone)) };
    }

    if (action === 'reopen') {
      if (b.status !== 'complete') throw new InputError('This battle is still running.', 409);
      const other = list.find((o) => o.id !== b.id && running(o));
      if (other) throw new InputError(`"${other.name}" is running. End it before reopening this one.`, 409);
      fx.log.push(`Reopened the provider battle "${b.name}"`);
      return { ...b, status: b.rounds.length ? ('live' as const) : ('open' as const), champion: null, completedAt: null };
    }

    if (action === 'draw') {
      drawSemi(b, fx);
      return b;
    }

    needLive(b);

    if (action === 'finish') {
      const final = finalOf(b);
      const semis = semisOf(b);
      // The final's winner; or, with one semi-final and no second, that semi-final's.
      const champion =
        final && final.winner !== null
          ? { round: 'final' as const, team: final.winner }
          : !final && semis.length === 1 && semis[0].winner !== null
            ? { round: semis[0].id, team: semis[0].winner }
            : null;
      complete(b, champion, fx);
      return b;
    }

    if (action === 'final') {
      if (finalOf(b)) throw new InputError('The final has already started.', 409);
      const [first, second] = [winnerOf(roundOf(b, 'semi1')), winnerOf(roundOf(b, 'semi2'))];
      if (semisOf(b).length < 2) throw new InputError('The final needs two semi-finals. Draw the second one, or end the battle here.', 409);
      if (!first || !second) throw new InputError('Both semi-finals need a winner before the final can start.', 409);
      // The same players on the same slots, with nothing played yet.
      const fresh = (t: ProviderTeam, from: 'semi1' | 'semi2'): ProviderTeam => ({ provider: t.provider, from, members: t.members.map((x) => ({ ...x, bet: null, payout: null })) });
      const teams = [fresh(first, 'semi1'), fresh(second, 'semi2')];
      b.rounds = [...b.rounds, { id: 'final', teams, winner: null, picked: false }];
      fx.say.push(`The final of ${b.name}: ${teams.map(crewLine).join(' against ')}. Same crews, same slots, fresh bonuses.`);
      fx.log.push(`Started the final of "${b.name}": ${teams[0].provider} against ${teams[1].provider}`);
      return b;
    }

    const round = roundAt(b, body.round);
    const title = ROUND_NAMES[round.id];

    if (action === 'cancel') {
      if (b.rounds[b.rounds.length - 1] !== round) throw new InputError('Only the newest round can be taken back.', 409);
      if (roundPlayed(round) > 0) throw new InputError('Undo the results in that round first.', 409);
      b.rounds = b.rounds.slice(0, -1);
      // A semi-final's players wait again; a final's players are still on their semi-final crews.
      if (round.id !== 'final') {
        const back: ProviderEntry[] = round.teams.flatMap((t) => t.members.map(({ bet: _bet, payout: _payout, ...entry }) => entry));
        b.pool = [...back, ...b.pool].sort((x, y) => x.at - y.at);
      }
      if (b.rounds.length === 0) b.status = 'open';
      fx.log.push(`Took back ${title.toLowerCase()} of "${b.name}"`);
      return b;
    }

    needUnlocked(b, round);

    if (action === 'roll') {
      const waiting = membersToPlay(round);
      if (waiting.length === 0) throw new InputError('Every bonus in that round has been played.');
      // Rolling again moves on from the player the last roll chose, when there is another to move to.
      const others = waiting.filter((w) => !(w.team === round.upNext?.team && w.member === round.upNext?.member));
      const from = others.length ? others : waiting;
      const chosen = from[randomInt(from.length)];
      round.upNext = chosen;
      const who = round.teams[chosen.team].members[chosen.member];
      fx.say.push(`The roll picks @${who.name} for ${round.teams[chosen.team].provider} in ${b.name}: ${who.slot} is up next.`);
      return b;
    }

    const t = teamAt(round, body.team);
    const was = round.winner;

    if (action === 'pick') {
      const tied = leaders(round);
      if (tied.length < 2) throw new InputError(roundDone(round) ? 'That round is already decided by its results.' : 'Every result is needed before a winner can be picked.', 409);
      if (!tied.includes(t)) throw new InputError('Pick one of the crews that are level.');
      round.winner = t;
      round.picked = true;
      announce(b, round, was, fx);
      return b;
    }

    const member = typeof body.member === 'number' ? round.teams[t].members[body.member] : undefined;
    if (!member) throw new InputError('Pick one of the players on that crew.');

    if (action === 'undo') {
      if (member.payout === null) throw new InputError('There is nothing to undo for that player.');
      member.bet = null;
      member.payout = null;
      settle(b);
      return b;
    }

    // result
    if (member.payout !== null) throw new InputError('That player already has a result. Undo it first.');
    const blank = (raw: unknown) => raw === undefined || raw === null || raw === '';
    if (blank(body.bet)) throw new InputError('Enter the bet for this bonus first.');
    if (blank(body.payout)) throw new InputError('Enter what the bonus paid. Type 0 if it paid nothing.');
    const bet = amount(body.bet, 'The bet', 1_000_000);
    if (bet <= 0) throw new InputError('The bet must be more than 0.');
    member.bet = bet;
    member.payout = amount(body.payout, 'The payout');
    // A roll is used once the player it chose has been played.
    if (round.upNext && round.teams[round.upNext.team]?.members[round.upNext.member] === member) round.upNext = null;
    settle(b);
    announce(b, round, was, fx);
    return b;
  });

  return json(200, action === 'delete' ? { battles: result.battles } : result);
};
