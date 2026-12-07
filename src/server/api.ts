import 'server-only';

import { after } from 'next/server';

import { SITE } from '@/lib/site';

import { handleAdmin } from './admin';
import { handleAccount, handleAuth, isAdmin, isMod, sessionFromRequest } from './auth';
import { handleBattles } from './battles';
import { handleBingo } from './bingo';
import { handleCalls } from './calls';
import { handleClaims } from './claims';
import { handleEarn, tick } from './earn';
import { handleHunts } from './hunts';
import { InputError, json, type Ctx, type Handler } from './http';
import { handleWebhook, hookTick } from './kick/chat';
import { handleKick } from './kick/routes';
import { handleProvider } from './provider';
import { serverless, settle } from './runtime';
import { handleShop } from './shop';

/**
 * Every /api route. Each feature exports a handler that answers its own routes
 * and returns null for the rest; the first answer wins.
 *
 * /api/admin/* is refused here unless the visitor is an admin, or a mod using
 * one of the routes mods are allowed, so no feature has to check it itself.
 */

const FEATURES: Handler[] = [handleAuth, handleAccount, handleShop, handleHunts, handleBattles, handleBingo, handleProvider, handleCalls, handleClaims, handleEarn, handleKick, handleAdmin];

/**
 * What a mod may call: the stream tools and the order queue. Shop items,
 * Berries, players, prize claims, the mod list and the chat bot stay admins-only.
 */
const MOD_ROUTES = [
  /^\/api\/admin\/overview$/,
  /^\/api\/admin\/shop\/orders(\/|$)/,
  /^\/api\/admin\/hunts(\/|$)/,
  /^\/api\/admin\/battles(\/|$)/,
  /^\/api\/admin\/calls(\/|$)/,
  /^\/api\/admin\/bingo(\/|$)/,
  /^\/api\/admin\/provider(\/|$)/,
];

/**
 * The address the site answers as: what Kick is told to send people back to.
 *
 * AUTH_URL wins when set. Otherwise a visit to the site's own domain is
 * answered as SITE.url whether it came in with www. or without, because the
 * Kick app lists one address and refuses any other. Anywhere else (localhost,
 * a preview link) it is the address the visit came in on.
 */
function publicBase(proto: string, host: string): string {
  const fixed = (process.env.AUTH_URL ?? '').trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');
  const site = URL.parse(SITE.url);
  return site && bare(host) === bare(site.host) ? SITE.url : `${proto}://${host}`;
}

/**
 * What a serverless host does once it has answered: finish the work started
 * beside the answer (a log line, a chat message, a chat command), then the
 * timed work a server that stays up does from a timer.
 */
async function afterwards() {
  await settle();
  await tick();
  await hookTick().catch((err) => console.error('[kick] could not check the webhook:', err));
  await settle();
}

export async function handleApi(req: Request): Promise<Response> {
  const res = await answer(req);
  // `after` keeps the function alive until this is done; a server that stays up needs no telling.
  if (serverless()) after(afterwards);
  return res;
}

async function answer(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, '');
    // Kick's webhook is checked against its signature, which covers the body
    // exactly as sent: it is answered before anything reads or parses it.
    if (pathname === '/api/kick/webhook') return await handleWebhook(req);

    // The host's daily cron (vercel.json): the timed work, for a day when nobody visits.
    if (pathname === '/api/cron') {
      const secret = (process.env.CRON_SECRET ?? '').trim();
      if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) return json(401, { error: 'Not allowed.' });
      await tick(true);
      await hookTick();
      return json(200, { ok: true });
    }

    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host;
    const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || url.protocol.replace(':', '');
    const base = publicBase(proto, host);

    // A POST from another site's page is refused: the session cookie is not theirs to spend.
    if (req.method === 'POST') {
      const origin = req.headers.get('origin');
      const sameSite = !origin || origin === base || URL.parse(origin)?.host === host;
      if (!sameSite) return json(403, { error: 'Wrong origin.' });
    }

    const user = sessionFromRequest(req);
    const admin = isAdmin(user);
    const mod = !admin && (await isMod(user));
    const raw: unknown = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const ctx: Ctx = {
      req,
      url,
      path: url.pathname.replace(/\/+$/, ''),
      method: req.method,
      user,
      admin,
      mod,
      body: raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {},
      base,
      secure: base.startsWith('https://'),
      actor: user?.kick.username ?? 'someone',
    };

    if (ctx.path.startsWith('/api/admin/') && !admin && !(mod && MOD_ROUTES.some((re) => re.test(ctx.path))))
      return json(user ? 403 : 401, { error: user ? 'Admins only.' : 'Log in with Kick first.' });

    for (const feature of FEATURES) {
      const res = await feature(ctx);
      if (res) return res;
    }
    return json(404, { error: 'Not found.' });
  } catch (err) {
    if (err instanceof InputError) return json(err.status, { error: err.message });
    console.error('[api]', err);
    return json(500, { error: 'Something went wrong on our side. Try again.' });
  }
}
