import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import { cookies as requestCookies } from 'next/headers';

import { SITE } from '@/lib/site';
import type { KickProfile, Me, Mod, Player, Session } from '@/lib/types';
import { balanceOf } from './berries';
import { noteFace } from './faces';
import { cookie, InputError, json, needPost, nowSeconds, parseCookies, redirect, seal, signedIn, text, unseal, type Handler } from './http';
import { read, storeKind, update } from './store';

/**
 * Log in with Kick (OAuth 2.1 with PKCE).
 *
 * The session is a signed cookie: readable JSON that nobody can edit. Accounts
 * live in the `players` table, one per Kick account (id `kick-<Kick user id>`).
 *
 *   GET  /api/auth/me              who is signed in, and what they may do
 *   GET  /api/auth/kick/login      sends the visitor to Kick (?return=/shop)
 *   GET  /api/auth/kick/callback   Kick sends them back here
 *   POST /api/auth/logout
 *   POST /api/account/roobet       { name }  the Roobet username prizes go to
 *
 * Needs in .env: SESSION_SECRET (32+ characters), KICK_CLIENT_ID and
 * KICK_CLIENT_SECRET (a Kick developer app whose redirect URL is
 * <site>/api/auth/kick/callback), and ADMIN_KICK_USERNAMES for the admin panel.
 */

export const SESSION_COOKIE = 'sk_session';
const STATE_COOKIE = 'sk_oauth';
const SESSION_DAYS = 30;
const STATE_MINUTES = 10;

const KICK_AUTHORIZE = 'https://id.kick.com/oauth/authorize';
const KICK_TOKEN = 'https://id.kick.com/oauth/token';
const KICK_USERS = 'https://api.kick.com/public/v1/users';
// Kick sits behind Cloudflare, which turns away requests without a browser-like UA.
const KICK_UA = 'Mozilla/5.0';

const env = (name: string) => (process.env[name] ?? '').trim();

function secret(): string | null {
  const s = env('SESSION_SECRET');
  return s.length >= 32 ? s : null;
}

/** True once everything a Kick login needs is in the environment. */
export const kickReady = () => Boolean(secret() && env('KICK_CLIENT_ID') && env('KICK_CLIENT_SECRET'));

/* ---------------------------------------------------------------- session */

function sessionFromToken(token: string | undefined): Session | null {
  const s = secret();
  if (!s) return null;
  const user = unseal<Session>(token, s);
  return user?.id && user.kick?.username ? user : null;
}

export const sessionFromRequest = (req: Request) => sessionFromToken(parseCookies(req.headers.get('cookie'))[SESSION_COOKIE]);

/** The signed-in visitor, for a server component. */
export async function getSession(): Promise<Session | null> {
  return sessionFromToken((await requestCookies()).get(SESSION_COOKIE)?.value);
}

/**
 * Admins: Kick usernames in ADMIN_KICK_USERNAMES (comma separated), checked on
 * every request. The name comes from a Kick sign-in, so it cannot be claimed
 * without that account.
 */
export const adminNames = () =>
  env('ADMIN_KICK_USERNAMES')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((n) => n.toLowerCase());

export const isAdmin = (user: Session | null) => Boolean(user && adminNames().includes(user.kick.username.toLowerCase()));

/** Mods: Kick accounts an admin has let into the stream tools (table `mods`). */
export const listMods = () => read<Mod[]>('mods', []);

export async function isMod(user: Session | null): Promise<boolean> {
  if (!user) return false;
  const name = user.kick.username.toLowerCase();
  return (await listMods()).some((m) => m.kick === name);
}

/* ---------------------------------------------------------------- players */

export const allPlayers = () => read<Player[]>('players', []);

export async function findPlayer(id: string): Promise<Player | null> {
  return (await allPlayers()).find((p) => p.id === id) ?? null;
}

async function remember(session: Session) {
  const t = nowSeconds();
  await update<Player[]>(
    'players',
    (list) => {
      const i = list.findIndex((p) => p.id === session.id);
      const profile: Player = {
        ...(i >= 0 ? list[i] : { roobet: null, firstSeen: t }),
        id: session.id,
        name: session.kick.username,
        avatar: session.kick.avatar,
        kick: session.kick,
        lastSeen: t,
      };
      if (i >= 0) list[i] = profile;
      else list.push(profile);
      return list;
    },
    [],
  );
  // Their picture goes beside their name wherever the site shows it. Not worth failing a login over.
  await noteFace(session.kick.username, session.kick.avatar).catch((err) => console.error('[auth] Could not keep the profile picture:', err));
}

/* --------------------------------------------------------------- handlers */

/** Only ever send the visitor back to a page on this site. */
const safeReturn = (value: string | null, fallback = '/') =>
  value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : fallback;

export const handleAuth: Handler = async (ctx) => {
  const { path, url, base, secure, user } = ctx;
  if (!path.startsWith('/api/auth/')) return null;
  const route = path.slice('/api/auth/'.length);
  const s = secret();

  /** Back to where they were, with a line saying what went wrong. */
  const failBack = (returnTo: string, message: string, cookies: string[] = []) => {
    const back = new URL(returnTo, base);
    back.searchParams.set('auth_error', message);
    return redirect(back.toString(), cookies);
  };

  if (route === 'me') {
    const me: Me = {
      user,
      admin: isAdmin(user),
      mod: await isMod(user),
      berries: user ? await balanceOf(user.kick.username) : 0,
      roobet: user ? ((await findPlayer(user.id))?.roobet ?? null) : null,
      kickReady: kickReady(),
    };
    // Each visit restarts the 30 days, so regulars stay signed in.
    return json(200, me, user && s ? [cookie(SESSION_COOKIE, seal(user, s), SESSION_DAYS * 86400, secure)] : []);
  }

  if (route === 'logout') {
    needPost(ctx);
    return json(200, { user: null }, [cookie(SESSION_COOKIE, '', 0, secure)]);
  }

  if (route === 'kick/login') {
    const returnTo = safeReturn(url.searchParams.get('return'));
    if (!s || !kickReady()) return failBack(returnTo, 'Kick login is not set up on this site yet.');
    if (user) return redirect(new URL(returnTo, base).toString());

    const verifier = randomBytes(48).toString('base64url');
    const state = { state: randomBytes(16).toString('base64url'), verifier, returnTo, expires: nowSeconds() + STATE_MINUTES * 60 };
    const to = new URL(KICK_AUTHORIZE);
    to.searchParams.set('client_id', env('KICK_CLIENT_ID'));
    to.searchParams.set('response_type', 'code');
    to.searchParams.set('redirect_uri', `${base}/api/auth/kick/callback`);
    to.searchParams.set('scope', 'user:read');
    to.searchParams.set('state', state.state);
    to.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
    to.searchParams.set('code_challenge_method', 'S256');
    return redirect(to.toString(), [cookie(STATE_COOKIE, seal(state, s), STATE_MINUTES * 60, secure)]);
  }

  if (route === 'kick/callback') {
    if (!s) return failBack('/', 'Kick login is not set up on this site yet.');
    type Saved = { state: string; verifier: string; returnTo: string; expires: number };
    const saved = unseal<Saved>(parseCookies(ctx.req.headers.get('cookie'))[STATE_COOKIE], s);
    const returnTo = safeReturn(saved?.returnTo ?? null);
    const clearState = cookie(STATE_COOKIE, '', 0, secure);

    if (url.searchParams.get('error')) return failBack(returnTo, 'Kick login was cancelled.', [clearState]);
    if (!saved?.verifier || saved.expires < nowSeconds() || saved.state !== url.searchParams.get('state'))
      return failBack(returnTo, 'That login link expired. Try again.', [clearState]);
    const code = url.searchParams.get('code');
    if (!code) return failBack(returnTo, 'Kick login failed. Try again.', [clearState]);

    try {
      const tokenRes = await fetch(KICK_TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': KICK_UA },
        body: new URLSearchParams({
          client_id: env('KICK_CLIENT_ID'),
          client_secret: env('KICK_CLIENT_SECRET'),
          grant_type: 'authorization_code',
          code,
          redirect_uri: `${base}/api/auth/kick/callback`,
          code_verifier: saved.verifier,
        }),
        cache: 'no-store',
      });
      const token = (await tokenRes.json().catch(() => null)) as { access_token?: string } | null;
      if (!tokenRes.ok || !token?.access_token) {
        console.error('[auth] Kick token exchange failed:', tokenRes.status);
        return failBack(returnTo, 'Kick would not log you in. Try again.', [clearState]);
      }

      const meRes = await fetch(KICK_USERS, {
        headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json', 'User-Agent': KICK_UA },
        cache: 'no-store',
      });
      const body = (await meRes.json().catch(() => null)) as { data?: unknown } | null;
      const me = (Array.isArray(body?.data) ? body.data[0] : body?.data) as
        | { user_id?: number | string; name?: string; profile_picture?: string }
        | undefined;
      if (!meRes.ok || !me?.user_id) return failBack(returnTo, 'Kick would not say who you are. Try again.', [clearState]);

      const kick: KickProfile = {
        id: String(me.user_id),
        username: me.name ?? `kick-${me.user_id}`,
        avatar: typeof me.profile_picture === 'string' && me.profile_picture.startsWith('https://') ? me.profile_picture : null,
      };
      const session: Session = { id: `kick-${kick.id}`, kick, signedInAt: nowSeconds() };
      // Kick has answered by here. If the site's own data cannot be written
      // (a host with no disk that persists), say that, not that Kick is down.
      try {
        await remember(session);
      } catch (err) {
        console.error('[auth] Could not save the player:', err);
        const noDatabase = Boolean(process.env.VERCEL) && storeKind() === 'files';
        return failBack(returnTo, noDatabase ? 'Kick logged you in, but this site has no database connected yet, so it could not save your account.' : 'Kick logged you in, but this site could not save your account. Try again.', [clearState]);
      }
      return redirect(new URL(returnTo, base).toString(), [clearState, cookie(SESSION_COOKIE, seal(session, s), SESSION_DAYS * 86400, secure)]);
    } catch (err) {
      console.error('[auth] Kick login threw:', err);
      return failBack(returnTo, 'Could not reach Kick. Try again.', [clearState]);
    }
  }

  return json(404, { error: 'Not found.' });
};

export const handleAccount: Handler = async (ctx) => {
  if (ctx.path !== '/api/account/roobet') return null;
  needPost(ctx);
  const user = signedIn(ctx);
  const name = text(ctx.body.name, 'Roobet username', 30, false);
  if (name && !/^[\w.-]{2,30}$/.test(name)) throw new InputError('That does not look like a Roobet username.');
  await remember(user);
  await update<Player[]>(
    'players',
    (list) => {
      // One Roobet name, one account: what it wagers earns Berries, and those must not be paid twice or to a stranger.
      if (name && list.some((p) => p.id !== user.id && p.roobet?.toLowerCase() === name.toLowerCase()))
        throw new InputError(`That Roobet username is already on another account. If it is yours, ask ${SITE.name} to free it.`, 409);
      return list.map((p) => (p.id === user.id ? { ...p, roobet: name || null } : p));
    },
    [],
  );
  return json(200, { roobet: name || null });
};
