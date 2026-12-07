import 'server-only';

import type { Claim, ClaimStatus } from '@/lib/types';
import { logActivity } from './activity';
import { InputError, json, needPost, newId, nowSeconds, signedIn, text, type Handler } from './http';
import { read, update } from './store';

/**
 * Prize claims. Someone who won something says what it was and where to send
 * it: their Roobet username and their Discord. The claim then waits in the
 * admin panel until an admin marks it paid, or turns it down with a reason the
 * claimant sees.
 *
 * A claim pays nothing by itself. It is a note to the admins, who check it
 * against what was really won; the Kick name on it comes from the login, so it
 * cannot be made up.
 *
 *   POST /api/claims                 { prize, roobet, discord }   signed in
 *   GET  /api/admin/claims?status=   pending | paid | rejected | all
 *   POST /api/admin/claims/<id>      { action: 'paid' } | { action: 'reject', reason }
 */

const CLAIMS = 'claims';
const MAX_CLAIMS = 5000;
/** One person can have this many waiting at once: enough for a good week, too few to flood the queue. */
const MAX_WAITING = 5;
const STATUSES: ClaimStatus[] = ['pending', 'paid', 'rejected'];

const allClaims = () => read<Claim[]>(CLAIMS, []);
export const claimsOf = async (userId: string) => (await allClaims()).filter((c) => c.userId === userId).slice(0, 30);
export const pendingClaimCount = async () => (await allClaims()).filter((c) => c.status === 'pending').length;

export const handleClaims: Handler = async (ctx) => {
  const { path, body } = ctx;

  if (path === '/api/claims') {
    needPost(ctx);
    const user = signedIn(ctx);
    const prize = text(body.prize, 'What you won', 200);
    const roobet = text(body.roobet, 'Your Roobet username', 30);
    if (!/^[\w.-]{2,30}$/.test(roobet)) throw new InputError('That does not look like a Roobet username.');
    const discord = text(body.discord, 'Your Discord username', 40).replace(/^@/, '');
    if (discord.length < 2) throw new InputError('That does not look like a Discord username.');

    const claim: Claim = {
      id: newId(),
      userId: user.id,
      kick: user.kick.username,
      prize,
      roobet,
      discord,
      status: 'pending',
      at: nowSeconds(),
      decidedAt: null,
      decidedBy: null,
      reason: '',
    };
    await update<Claim[]>(
      CLAIMS,
      (list) => {
        const waiting = list.filter((c) => c.userId === user.id && c.status === 'pending');
        if (waiting.some((c) => c.prize.toLowerCase() === prize.toLowerCase())) throw new InputError('You have already sent that claim. It is waiting to be paid.', 409);
        if (waiting.length >= MAX_WAITING) throw new InputError(`You have ${MAX_WAITING} claims waiting already. Send another once one of them is settled.`, 409);
        return [claim, ...list].slice(0, MAX_CLAIMS);
      },
      [],
    );
    return json(200, { claim });
  }

  if (path === '/api/admin/claims') {
    const status = ctx.url.searchParams.get('status') ?? 'pending';
    const all = await allClaims();
    const counts = Object.fromEntries(STATUSES.map((s) => [s, all.filter((c) => c.status === s).length]));
    const claims = (status === 'all' ? all : all.filter((c) => c.status === status)).slice(0, 200);
    return json(200, { claims, counts });
  }

  const m = /^\/api\/admin\/claims\/([\w-]+)$/.exec(path);
  if (m) {
    needPost(ctx);
    if (body.action !== 'paid' && body.action !== 'reject') throw new InputError('Mark the claim paid, or reject it.');
    const to: ClaimStatus = body.action === 'paid' ? 'paid' : 'rejected';
    const reason = to === 'rejected' ? text(body.reason, 'A reason the player will see', 140) : '';
    const id = m[1];

    const settled: Claim[] = [];
    await update<Claim[]>(
      CLAIMS,
      (list) => {
        const claim = list.find((c) => c.id === id);
        if (!claim) throw new InputError('That claim is gone.', 404);
        // Only a waiting claim can be settled, so two admins cannot both pay it.
        if (claim.status !== 'pending') throw new InputError(`That claim was already ${claim.status === 'paid' ? 'paid' : 'rejected'} by ${claim.decidedBy}.`, 409);
        const next: Claim = { ...claim, status: to, decidedAt: nowSeconds(), decidedBy: ctx.actor, reason };
        settled.push(next);
        return list.map((c) => (c.id === id ? next : c));
      },
      [],
    );
    const claim = settled[0];
    logActivity(ctx.actor, `${to === 'paid' ? 'Paid' : 'Rejected'} ${claim.kick}'s claim for "${claim.prize}"`);
    return json(200, { claim });
  }

  return null;
};
