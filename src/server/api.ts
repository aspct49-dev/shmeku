import 'server-only';

import { handleAdmin } from './admin';
import { handleAccount, handleAuth, isAdmin, isMod, sessionFromRequest } from './auth';
import { handleBattles } from './battles';
import { handleBingo } from './bingo';
import { handleCalls } from './calls';
import { handleEarn } from './earn';
import { handleHunts } from './hunts';
import { InputError, json, type Ctx, type Handler } from './http';
import { handleWebhook } from './kick/chat';
import { handleKick } from './kick/routes';
import { handleProvider } from './provider';
import { handleShop } from './shop';

/**
 * Every /api route. Each feature exports a handler that answers its own routes
 * and returns null for the rest; the first answer wins.
 *
 * /api/admin/* is refused here unless the visitor is an admin, or a mod using
 * one of the routes mods are allowed, so no feature has to check it itself.
 */

const FEATURES: Handler[] = [handleAuth, handleAccount, handleShop, handleHunts, handleBattles, handleBingo, handleProvider, handleCalls, handleEarn, handleKick, handleAdmin];

/**
 * What a mod may call: the stream tools and the order queue. Shop items,
 * Berries, players, the mod list and the chat bot stay admins-only.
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

export async function handleApi(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    // Kick's webhook is checked against its signature, which covers the body
    // exactly as sent: it is answered before anything reads or parses it.
    if (url.pathname.replace(/\/+$/, '') === '/api/kick/webhook') return await handleWebhook(req);

    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host;
    const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || url.protocol.replace(':', '');
    const base = (process.env.AUTH_URL ?? '').trim().replace(/\/+$/, '') || `${proto}://${host}`;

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
