import 'server-only';

import type { Mod, Player } from '@/lib/types';
import { logActivity, recentActivity } from './activity';
import { adminNames, allPlayers, isAdmin, kickReady, listMods } from './auth';
import { allBattles } from './battles';
import { adjustBerries, allPurses, berriesLog } from './berries';
import { pendingClaimCount } from './claims';
import { allHunts } from './hunts';
import { InputError, json, kickName, needPost, nowSeconds, text, type Handler } from './http';
import { pendingOrderCount } from './shop';
import { update } from './store';

/**
 * The admin panel's own routes (the features keep theirs beside their logic).
 *
 *   GET  /api/admin/overview        what is waiting, and whether login is set up
 *   GET  /api/admin/players?q=      accounts and Berry balances
 *   POST /api/admin/players/roobet  { name }  take the Roobet name off that account
 *   POST /api/admin/berries         { name, delta, reason }  give (+) or take (−)
 *   GET  /api/admin/berries/log     the last changes
 *   GET  /api/admin/mods            · POST { add: name } | { remove: name }
 *   GET  /api/admin/activity        what admins and mods did
 */

const MAX_MODS = 50;

export const handleAdmin: Handler = async (ctx) => {
  const { path, method, body } = ctx;
  if (!path.startsWith('/api/admin/')) return null;

  if (path === '/api/admin/overview') {
    // A mod sees this page too, but prize claims are the admins': a mod is told nothing about them.
    const [players, purses, pending, claims, hunts, battles] = await Promise.all([allPlayers(), allPurses(), pendingOrderCount(), ctx.admin ? pendingClaimCount() : null, allHunts(), allBattles()]);
    const hunt = hunts.find((h) => h.status !== 'finished') ?? null;
    const battle = battles.find((b) => b.status === 'open' || b.status === 'live') ?? null;
    return json(200, {
      players: players.length,
      berries: purses.reduce((sum, p) => sum + p.balance, 0),
      pendingOrders: pending,
      pendingClaims: claims,
      hunt: hunt && { name: hunt.name, status: hunt.status, guesses: hunt.guesses.length },
      battle: battle && { name: battle.name, status: battle.status, entrants: battle.entrants.length, size: battle.size },
      kickReady: kickReady(),
      admins: adminNames(),
    });
  }

  if (path === '/api/admin/players') {
    const q = (ctx.url.searchParams.get('q') ?? '').trim().toLowerCase();
    const [players, purses] = await Promise.all([allPlayers(), allPurses()]);
    const byName = new Map(players.map((p) => [p.name.toLowerCase(), p]));
    // Everyone with an account, and every viewer holding Berries who has not logged in yet.
    const names = new Set([...byName.keys(), ...purses.map((p) => p.name.toLowerCase())]);
    const purseOf = new Map(purses.map((p) => [p.name.toLowerCase(), p]));
    const rows = [...names]
      .map((key) => {
        const player = byName.get(key);
        const purse = purseOf.get(key);
        return {
          name: player?.name ?? purse?.name ?? key,
          avatar: player?.avatar ?? null,
          roobet: player?.roobet ?? null,
          berries: purse?.balance ?? 0,
          earned: purse?.earned ?? 0,
          signedUp: Boolean(player),
          lastSeen: player?.lastSeen ?? null,
        };
      })
      .filter((r) => !q || r.name.toLowerCase().includes(q) || (r.roobet ?? '').toLowerCase().includes(q))
      .sort((a, b) => b.berries - a.berries || a.name.localeCompare(b.name));
    return json(200, { players: rows.slice(0, 200), total: rows.length });
  }

  // A Roobet name can be on one account only, so this frees one that was claimed by mistake.
  if (path === '/api/admin/players/roobet') {
    needPost(ctx);
    const name = kickName(body.name);
    let had = false;
    await update<Player[]>(
      'players',
      (list) =>
        list.map((p) => {
          if (p.name.toLowerCase() !== name.toLowerCase() || !p.roobet) return p;
          had = true;
          return { ...p, roobet: null };
        }),
      [],
    );
    if (!had) throw new InputError(`${name} has no Roobet name on their account.`, 404);
    logActivity(ctx.actor, `Took the Roobet name off ${name}'s account`);
    return json(200, { ok: true });
  }

  if (path === '/api/admin/berries') {
    needPost(ctx);
    const name = kickName(body.name);
    const delta = Number(body.delta);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10_000_000) throw new InputError('Enter a whole number of Berries, not zero.');
    const reason = text(body.reason, 'Reason', 100, false);
    let balance: number;
    try {
      balance = await adjustBerries(name, delta, { kind: 'admin', reason, by: ctx.actor });
    } catch (err) {
      if (err instanceof InputError && err.status === 409) throw new InputError(`${name} does not have that many Berries to take.`, 409);
      throw err;
    }
    logActivity(ctx.actor, `${delta > 0 ? 'Gave' : 'Took'} ${Math.abs(delta).toLocaleString('en-US')} Berries ${delta > 0 ? 'to' : 'from'} ${name}${reason ? ` (${reason})` : ''}`);
    return json(200, { name, balance });
  }

  if (path === '/api/admin/berries/log') return json(200, { log: (await berriesLog()).slice(0, 200) });

  if (path === '/api/admin/activity') return json(200, { activity: (await recentActivity()).slice(0, 200) });

  if (path === '/api/admin/mods') {
    if (method === 'GET') return json(200, { mods: await listMods(), admins: adminNames() });
    needPost(ctx);
    if (typeof body.remove === 'string') {
      const gone = body.remove.toLowerCase();
      const mods = await update<Mod[]>('mods', (list) => list.filter((m) => m.kick !== gone), []);
      logActivity(ctx.actor, `Removed ${body.remove} as a mod`);
      return json(200, { mods, admins: adminNames() });
    }
    const name = kickName(body.add);
    const kick = name.toLowerCase();
    if (isAdmin({ id: '', signedInAt: 0, kick: { id: '', username: name, avatar: null } })) throw new InputError(`${name} is already an admin.`, 409);
    const mods = await update<Mod[]>(
      'mods',
      (list) => {
        if (list.some((m) => m.kick === kick)) throw new InputError(`${name} is already a mod.`, 409);
        if (list.length >= MAX_MODS) throw new InputError(`The panel holds ${MAX_MODS} mods at most.`, 409);
        return [...list, { kick, name, addedBy: ctx.actor, at: nowSeconds() }];
      },
      [],
    );
    logActivity(ctx.actor, `Made ${name} a mod`);
    return json(200, { mods, admins: adminNames() });
  }

  return null;
};
