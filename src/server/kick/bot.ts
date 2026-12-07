import 'server-only';

import { createHash, randomBytes } from 'node:crypto';

import { logActivity } from '../activity';
import { cookie, nowSeconds, parseCookies, redirect, seal, unseal, type Ctx } from '../http';
import { background } from '../runtime';
import { read, update } from '../store';
import { channelInfo, channelSlug } from './chat';

/**
 * The account that talks in chat. An admin connects it once from the admin
 * panel: Kick asks whoever is logged in on kick.com in that browser to let the
 * app send chat messages, and the tokens are kept in the `bot` table. It can
 * be the streamer's own account or a separate bot account.
 *
 *   sendChat('Slot calls are open!')   never throws; a no-op until connected
 *
 * Uses the same Kick app as the login. The app needs the redirect URL
 * <site>/api/kick/bot/callback and the chat:write scope.
 */

const TABLE = 'bot';
const STATE_COOKIE = 'sk_bot_oauth';
const STATE_MINUTES = 10;
const UA = 'Mozilla/5.0';
const AUTHORIZE = 'https://id.kick.com/oauth/authorize';
const TOKEN = 'https://id.kick.com/oauth/token';
const REVOKE = 'https://id.kick.com/oauth/revoke';
const API = 'https://api.kick.com/public/v1';

const MAX_LENGTH = 500;
const MAX_QUEUE = 20;
const GAP_MS = 1500;

type Bot = {
  accessToken: string;
  refreshToken: string;
  /** Milliseconds. */
  expiresAt: number;
  scope: string;
  botUsername: string;
  botUserId: string;
  connectedAt: number;
  connectedBy: string;
  /** Why the last send or refresh failed; empty when all is well. */
  error: string;
};

type Runtime = { queue: string[]; draining: boolean; refreshing: Promise<Bot | null> | null; lastSentAt: number | null };
const holder = globalThis as typeof globalThis & { __shmekuBot?: Runtime };
const rt = (holder.__shmekuBot ??= { queue: [], draining: false, refreshing: null, lastSentAt: null });

const env = (name: string) => (process.env[name] ?? '').trim();
const secret = () => (env('SESSION_SECRET').length >= 32 ? env('SESSION_SECRET') : null);
const appReady = () => Boolean(secret() && env('KICK_CLIENT_ID') && env('KICK_CLIENT_SECRET'));

const load = () => read<Bot | null>(TABLE, null);
const save = (fn: (bot: Bot | null) => Bot | null | Promise<Bot | null>) => update<Bot | null>(TABLE, fn, null);
const note = (error: string) => save((bot) => (bot ? { ...bot, error } : bot)).catch(() => {});

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': UA },
    body: new URLSearchParams({ client_id: env('KICK_CLIENT_ID'), client_secret: env('KICK_CLIENT_SECRET'), ...params }),
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string } | null;
  return { status: res.status, ok: res.ok && Boolean(body?.access_token), body };
}

/* ---------------------------------------------------------------- connect */

/** GET /api/admin/kick/bot/connect: send the admin to Kick to approve the bot account. */
export function startBotConnect(ctx: Ctx): Response {
  const s = secret();
  const back = (message: string) => redirect(`${ctx.base}/admin?tab=bot&bot_error=${encodeURIComponent(message)}`);
  if (!s || !appReady()) return back('Put the Kick app id and secret in .env first.');

  const verifier = randomBytes(48).toString('base64url');
  const state = { state: randomBytes(16).toString('base64url'), verifier, expires: nowSeconds() + STATE_MINUTES * 60 };
  const to = new URL(AUTHORIZE);
  to.searchParams.set('client_id', env('KICK_CLIENT_ID'));
  to.searchParams.set('response_type', 'code');
  to.searchParams.set('redirect_uri', `${ctx.base}/api/kick/bot/callback`);
  to.searchParams.set('scope', 'user:read chat:write');
  to.searchParams.set('state', state.state);
  to.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
  to.searchParams.set('code_challenge_method', 'S256');
  return redirect(to.toString(), [cookie(STATE_COOKIE, seal(state, s), STATE_MINUTES * 60, ctx.secure)]);
}

/** GET /api/kick/bot/callback: Kick sends the admin back here with a code. */
export async function finishBotConnect(ctx: Ctx): Promise<Response> {
  const s = secret();
  const clear = cookie(STATE_COOKIE, '', 0, ctx.secure);
  const back = (query: string) => redirect(`${ctx.base}/admin?tab=bot&${query}`, [clear]);
  const fail = (message: string) => back(`bot_error=${encodeURIComponent(message)}`);

  if (!ctx.admin) return fail('Only an admin can connect the bot. Log in to the site as an admin first.');
  if (!s || !appReady()) return fail('Put the Kick app id and secret in .env first.');
  type Saved = { state: string; verifier: string; expires: number };
  const saved = unseal<Saved>(parseCookies(ctx.req.headers.get('cookie'))[STATE_COOKIE], s);
  if (ctx.url.searchParams.get('error')) return fail('Kick did not approve the bot account.');
  if (!saved?.verifier || saved.expires < nowSeconds() || saved.state !== ctx.url.searchParams.get('state')) return fail('That link expired. Press Connect again.');
  const code = ctx.url.searchParams.get('code');
  if (!code) return fail('Kick sent no code. Press Connect again.');

  try {
    const token = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: `${ctx.base}/api/kick/bot/callback`, code_verifier: saved.verifier });
    if (!token.ok || !token.body?.access_token) {
      console.error('[bot] Kick token exchange failed:', token.status);
      return fail('Kick would not connect the account. Check the app has this redirect URL, then try again.');
    }
    const scope = token.body.scope ?? '';
    if (scope && !scope.split(/\s+/).includes('chat:write')) return fail('The Kick app did not grant chat:write. Tick that permission on the app, then connect again.');

    const meRes = await fetch(`${API}/users`, {
      headers: { Authorization: `Bearer ${token.body.access_token}`, Accept: 'application/json', 'User-Agent': UA },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
    const meBody = (await meRes.json().catch(() => null)) as { data?: unknown } | null;
    const me = (Array.isArray(meBody?.data) ? meBody.data[0] : meBody?.data) as { user_id?: number | string; name?: string } | undefined;
    if (!meRes.ok || !me?.user_id) return fail('Kick would not say which account that was. Try again.');

    const bot: Bot = {
      accessToken: token.body.access_token,
      refreshToken: token.body.refresh_token ?? '',
      expiresAt: Date.now() + (Number(token.body.expires_in) || 3600) * 1000,
      scope,
      botUsername: me.name ?? `kick-${me.user_id}`,
      botUserId: String(me.user_id),
      connectedAt: Date.now(),
      connectedBy: ctx.actor,
      error: '',
    };
    await save(() => bot);
    logActivity(ctx.actor, `Connected the chat bot account ${bot.botUsername}`);
    return back('bot_connected=1');
  } catch (err) {
    console.error('[bot] connect threw:', err);
    return fail('Could not reach Kick. Try again.');
  }
}

export async function disconnectBot(actor: string) {
  const bot = await load();
  if (!bot) return;
  await save(() => null);
  rt.queue = [];
  if (bot.refreshToken) {
    // Best effort: the tokens are gone from here either way.
    await fetch(`${REVOKE}?token=${encodeURIComponent(bot.refreshToken)}&token_hint_type=refresh_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
  }
  logActivity(actor, `Disconnected the chat bot account ${bot.botUsername}`);
}

/* ------------------------------------------------------------------ token */

/**
 * A new access token from the refresh token. Kick's refresh tokens work once,
 * so the renewal is done inside the table's own update: two callers, or two
 * copies of the site, wait their turn, and whoever comes second finds the new
 * tokens already there and uses them. `refused` is the access token Kick has
 * just turned down, when that is why a new one is wanted.
 */
function refresh(refused?: string): Promise<Bot | null> {
  rt.refreshing ??= (async () => {
    try {
      let failed = false;
      const bot = await save(async (cur) => {
        if (!cur?.refreshToken) return cur;
        const renewedSince = refused ? cur.accessToken !== refused : cur.expiresAt - Date.now() >= 5 * 60_000;
        if (renewedSince) return cur;
        const token = await tokenRequest({ grant_type: 'refresh_token', refresh_token: cur.refreshToken });
        if (!token.ok || !token.body?.access_token) {
          failed = true;
          // 400 or 401: Kick has dropped the grant. Anything else may pass.
          return { ...cur, error: token.status === 400 || token.status === 401 ? 'Kick signed the bot account out. Connect it again.' : `Kick answered ${token.status} when renewing the bot's access.` };
        }
        return {
          ...cur,
          accessToken: token.body.access_token,
          refreshToken: token.body.refresh_token || cur.refreshToken,
          expiresAt: Date.now() + (Number(token.body.expires_in) || 3600) * 1000,
          error: '',
        };
      });
      return bot?.refreshToken && !failed ? bot : null;
    } catch (err) {
      console.error('[bot] refresh threw:', err);
      return null;
    } finally {
      rt.refreshing = null;
    }
  })();
  return rt.refreshing;
}

async function usable(): Promise<Bot | null> {
  const bot = await load();
  if (!bot) return null;
  return bot.expiresAt - Date.now() < 5 * 60_000 ? refresh() : bot;
}

/* ------------------------------------------------------------------- send */

async function post(bot: Bot, content: string, broadcasterId: string) {
  return fetch(`${API}/chat`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bot.accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ type: 'user', content, broadcaster_user_id: Number(broadcasterId) }),
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });
}

/** Send one line now. Says what went wrong instead of throwing. */
async function deliver(content: string): Promise<string> {
  try {
    let bot = await usable();
    if (!bot) return (await load()) ? 'The bot account needs connecting again.' : 'No bot account is connected.';
    const channel = await channelInfo();
    if (!channel?.broadcasterId) return 'The channel could not be found on Kick.';

    let res = await post(bot, content, channel.broadcasterId);
    if (res.status === 401) {
      bot = await refresh(bot.accessToken);
      if (!bot) return 'The bot account needs connecting again.';
      res = await post(bot, content, channel.broadcasterId);
    }
    if (!res.ok) {
      const why = res.status === 403 ? 'Kick refused the message (403). Is the bot account banned or timed out in the channel?' : `Kick answered ${res.status} to a chat message.`;
      await note(why);
      return why;
    }
    rt.lastSentAt = Date.now();
    if (bot.error) await note('');
    return '';
  } catch (err) {
    console.error('[bot] send threw:', err);
    return 'Could not reach Kick.';
  }
}

async function drain() {
  if (rt.draining) return;
  rt.draining = true;
  try {
    while (rt.queue.length) {
      const line = rt.queue.shift() as string;
      await deliver(line);
      if (rt.queue.length) await new Promise((r) => setTimeout(r, GAP_MS));
    }
  } finally {
    rt.draining = false;
  }
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);

/**
 * Say something in chat. Queued, one line every 1.5 s; if more than 20 are
 * waiting the oldest is dropped. Never throws, and does nothing until a bot
 * account is connected, so features call it without checking.
 */
export function sendChat(text: string) {
  const line = tidy(text);
  if (!line) return;
  rt.queue.push(line);
  if (rt.queue.length > MAX_QUEUE) rt.queue.shift();
  // Tracked, so a host that freezes after the answer waits until the line has gone out.
  background(drain());
}

/** Send one line and wait for Kick's answer: for the Test button. Returns '' or what went wrong. */
export const sendChatNow = (text: string) => deliver(tidy(text));

export async function botStatus() {
  const bot = await load();
  return {
    appReady: appReady(),
    channel: channelSlug(),
    connected: Boolean(bot),
    username: bot?.botUsername ?? null,
    connectedAt: bot?.connectedAt ?? null,
    connectedBy: bot?.connectedBy ?? null,
    error: bot?.error ?? '',
    lastSentAt: rt.lastSentAt,
    waiting: rt.queue.length,
  };
}
