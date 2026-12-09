import 'server-only';

import { createVerify, randomUUID } from 'node:crypto';

import { SOCIALS } from '@/lib/site';
import { emitChat, emitSub, type ChatMessage } from '../chatbus';
import { json } from '../http';
import { background, serverless } from '../runtime';
import { read, update } from '../store';

/**
 * Listening to the Kick channel's chat. Two sources feed the chat bus, and the
 * bus drops whichever copy of a message arrives second:
 *
 *   1. Kick's chat socket, the one the kick.com page itself uses. It needs no
 *      credentials and works from localhost, but it is not a documented API:
 *      Kick can change it without notice.
 *   2. Kick's official webhook (POST /api/kick/webhook, event
 *      chat.message.sent), signed by Kick. It needs the Kick app's id and
 *      secret, "Enable webhooks" switched on in the app with this site's
 *      public address, and so it never reaches a site on localhost.
 *
 * Subs and gifted subs come the same two ways (the socket's SubscriptionEvent
 * and GiftedSubscriptionsEvent; the webhook's channel.subscription.new,
 * .renewal and .gifts) and go to the bus's emitSub, which drops the repeat.
 *
 * The channel is KICK_CHANNEL in .env, or the one in SOCIALS.kick. If Kick's
 * channel lookup is blocked from the server, KICK_CHATROOM_ID and
 * KICK_BROADCASTER_ID can be set by hand.
 *
 * The state is on globalThis: one socket per server process, however many
 * times Next loads this module.
 *
 * On a serverless host (see ../runtime.ts) no socket can be kept open, so the
 * webhook is the only source there. What is known about the webhook is kept in
 * the `kickHook` table, because each copy of the site has its own memory, and
 * the hourly check that Kick is still subscribed is made by `hookTick` as
 * requests come in rather than by a timer.
 */

const UA = 'Mozilla/5.0';
const API = 'https://api.kick.com/public/v1';
const FALLBACK_PUSHER = { key: '34bf7a0ff419a2a775b9', cluster: 'us2' };

const PING_MS = 60_000;
const QUIET_MS = 150_000;
const KEY_TTL_MS = 60 * 60_000;
const CHANNEL_TTL_MS = 30 * 60_000;
const SUBSCRIPTION_CHECK_MS = 60 * 60_000;
const WEBHOOK_MAX_AGE_MS = 10 * 60_000;

type Channel = { slug: string; chatroomId: string | null; broadcasterId: string | null; at: number };

type State = {
  started: boolean;
  /** Bumped on every restart, so an old socket's timers know they are stale. */
  run: number;
  socket: WebSocket | null;
  socketState: 'off' | 'connecting' | 'open' | 'waiting';
  socketError: string;
  failures: number;
  lastFrameAt: number;
  timers: ReturnType<typeof setTimeout>[];
  pusher: { key: string; cluster: string; at: number } | null;
  channel: Channel | null;
  channelError: string;
  appToken: { token: string; expires: number } | null;
  publicKey: { pem: string; at: number } | null;
  webhook: { subscribed: boolean; error: string; lastAt: number | null; checkedAt: number | null };
};

const holder = globalThis as typeof globalThis & { __shmekuKickChat?: State };
const st = (holder.__shmekuKickChat ??= {
  started: false,
  run: 0,
  socket: null,
  socketState: 'off',
  socketError: '',
  failures: 0,
  lastFrameAt: 0,
  timers: [],
  pusher: null,
  channel: null,
  channelError: '',
  appToken: null,
  publicKey: null,
  webhook: { subscribed: false, error: '', lastAt: null, checkedAt: null },
});

const env = (name: string) => (process.env[name] ?? '').trim();
const say = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The Kick channel this site belongs to, as it appears in kick.com/<slug>. */
export function channelSlug(): string {
  const fromEnv = env('KICK_CHANNEL').replace(/^https?:\/\/(www\.)?kick\.com\//i, '');
  const slug = (fromEnv || (SOCIALS.kick ?? '').replace(/^https?:\/\/(www\.)?kick\.com\//i, '')).replace(/[/?#].*$/, '').toLowerCase();
  return /^[a-z0-9_-]{1,40}$/.test(slug) ? slug : '';
}

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', 'User-Agent': UA, ...(init.headers ?? {}) },
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

/* ---------------------------------------------------------------- channel */

/** An app token: the Kick app acting as itself, for the official API. */
export async function appToken(): Promise<string | null> {
  if (!env('KICK_CLIENT_ID') || !env('KICK_CLIENT_SECRET')) return null;
  if (st.appToken && st.appToken.expires > Date.now() + 60_000) return st.appToken.token;
  const body = (await getJson('https://id.kick.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env('KICK_CLIENT_ID'), client_secret: env('KICK_CLIENT_SECRET') }),
  })) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error('Kick gave no app token');
  st.appToken = { token: body.access_token, expires: Date.now() + (Number(body.expires_in) || 3600) * 1000 };
  return st.appToken.token;
}

/**
 * The channel's chatroom (for the socket) and its owner's user id (for the
 * webhook and for sending). Looked up at most every half hour.
 */
export async function channelInfo(force = false): Promise<Channel | null> {
  const slug = channelSlug();
  if (!slug) {
    st.channelError = 'No Kick channel is set (KICK_CHANNEL).';
    return null;
  }
  const fresh = st.channel && st.channel.slug === slug && Date.now() - st.channel.at < CHANNEL_TTL_MS;
  // The chatroom is only for the socket: a host that has none needs the owner's id and no more.
  const socketless = serverless();
  if (fresh && !force && (st.channel?.chatroomId || socketless) && st.channel?.broadcasterId) return st.channel;

  let chatroomId = env('KICK_CHATROOM_ID') || null;
  let broadcasterId = env('KICK_BROADCASTER_ID') || null;
  const problems: string[] = [];

  if (!socketless && (!chatroomId || !broadcasterId)) {
    try {
      const c = (await getJson(`https://kick.com/api/v2/channels/${slug}`)) as { chatroom?: { id?: number | string }; user_id?: number | string };
      chatroomId ??= c.chatroom?.id ? String(c.chatroom.id) : null;
      broadcasterId ??= c.user_id ? String(c.user_id) : null;
    } catch (err) {
      problems.push(`channel lookup: ${say(err)}`);
    }
  }
  // The official API knows the owner's id too, when the app's keys are in.
  if (!broadcasterId) {
    try {
      const token = await appToken();
      if (token) {
        const body = (await getJson(`${API}/channels?slug=${slug}`, { headers: { Authorization: `Bearer ${token}` } })) as { data?: { broadcaster_user_id?: number | string }[] };
        const id = body.data?.[0]?.broadcaster_user_id;
        if (id) broadcasterId = String(id);
      }
    } catch (err) {
      problems.push(`official lookup: ${say(err)}`);
    }
  }

  // Keep what an earlier lookup found if this one came back with less.
  const prev = st.channel?.slug === slug ? st.channel : null;
  st.channel = { slug, chatroomId: chatroomId ?? prev?.chatroomId ?? null, broadcasterId: broadcasterId ?? prev?.broadcasterId ?? null, at: Date.now() };
  const found = st.channel.broadcasterId && (st.channel.chatroomId || socketless);
  st.channelError = found ? '' : problems.join('; ') || (socketless ? 'Kick did not say who owns this channel. Are KICK_CLIENT_ID and KICK_CLIENT_SECRET set?' : 'Kick did not say which chatroom this channel has.');
  return st.channel;
}

/* ------------------------------------------------------------------- live */

const LIVE_TTL_MS = 2 * 60_000;

type Live = { live: boolean; at: number; error: string; asking: Promise<boolean> | null };
// Kept apart from `st`: a server that was already running when this was added
// has a state object without it.
const liveHolder = globalThis as typeof globalThis & { __shmekuKickLive?: Live };
const lv = (liveHolder.__shmekuKickLive ??= { live: false, at: 0, error: '', asking: null });

/** The channel page's own JSON: `livestream` is an object while live, null when not. */
async function liveByPage(slug: string): Promise<boolean> {
  const c = (await getJson(`https://kick.com/api/v2/channels/${slug}`)) as { livestream?: { is_live?: boolean } | null } | null;
  if (!c || typeof c !== 'object' || !('livestream' in c)) throw new Error('kick.com did not say whether the stream is live');
  return Boolean(c.livestream) && c.livestream?.is_live !== false;
}

/** The official API says it too, when the app's keys are in. Null without them. */
async function liveByApi(slug: string): Promise<boolean | null> {
  const token = await appToken();
  if (!token) return null;
  const body = (await getJson(`${API}/channels?slug=${slug}`, { headers: { Authorization: `Bearer ${token}` } })) as { data?: { stream?: { is_live?: boolean } }[] };
  const stream = body.data?.[0]?.stream;
  if (stream && typeof stream.is_live === 'boolean') return stream.is_live;
  throw new Error('api.kick.com did not say whether the stream is live');
}

async function askLive(slug: string): Promise<boolean> {
  const problems: string[] = [];
  // kick.com turns most data centres away, so a serverless host asks the official API first.
  const ways = serverless() ? [liveByApi, liveByPage] : [liveByPage, liveByApi];
  for (const way of ways) {
    try {
      const live = await way(slug);
      if (live !== null) return live;
    } catch (err) {
      problems.push(say(err));
    }
  }
  throw new Error(problems.join('; ') || 'KICK_CLIENT_ID and KICK_CLIENT_SECRET are not set.');
}

/**
 * Whether the channel is streaming right now. Asked of Kick at most every two
 * minutes. If Kick cannot be asked the answer is false ("not known" counts as
 * not live) and the reason is kept for `liveStatus`.
 */
export function isLive(): Promise<boolean> {
  if (lv.at && Date.now() - lv.at < LIVE_TTL_MS) return Promise.resolve(lv.live);
  lv.asking ??= (async () => {
    const slug = channelSlug();
    try {
      if (!slug) throw new Error('No Kick channel is set (KICK_CHANNEL).');
      lv.live = await askLive(slug);
      lv.error = '';
    } catch (err) {
      lv.live = false;
      lv.error = say(err);
    } finally {
      lv.at = Date.now();
      lv.asking = null;
    }
    return lv.live;
  })();
  return lv.asking;
}

/** The last answer `isLive` got, when, and why it could not be had (or ''). */
export const liveStatus = () => ({ live: lv.live, checkedAt: lv.at || null, error: lv.error });

/* ----------------------------------------------------------------- socket */

async function pusherKey(force = false) {
  if (st.pusher && !force && Date.now() - st.pusher.at < KEY_TTL_MS) return st.pusher;
  try {
    const body = (await getJson('https://web.kick.com/api/v1/realtime/connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: { id: randomUUID(), type: 'web' }, capabilities: { accepted_providers: [{ provider: 'pusher' }] } }),
    })) as { data?: { connections?: { credentials?: { app_key?: string; cluster?: string } }[] } };
    const found = body.data?.connections?.map((c) => c.credentials).find((c) => c?.app_key && c.cluster);
    if (found?.app_key && found.cluster) return (st.pusher = { key: found.app_key, cluster: found.cluster, at: Date.now() });
  } catch {
    // fall through to the key Kick has used for years
  }
  return (st.pusher = { ...FALLBACK_PUSHER, at: Date.now() });
}

function later(run: number, ms: number, fn: () => void) {
  const t = setTimeout(() => {
    st.timers = st.timers.filter((x) => x !== t);
    if (run === st.run) fn();
  }, ms);
  // The listener must never be what keeps a stopping server alive.
  t.unref?.();
  st.timers.push(t);
}

function retry(run: number, why: string) {
  if (run !== st.run) return;
  st.socketError = why;
  st.socketState = 'waiting';
  st.failures += 1;
  try {
    st.socket?.close();
  } catch {
    // already closed
  }
  st.socket = null;
  later(run, Math.min(60_000, 2000 * 2 ** Math.min(st.failures, 5)), () => void connect(run));
}

function messageFromSocket(raw: unknown): ChatMessage | null {
  const m = (typeof raw === 'string' ? JSON.parse(raw) : raw) as {
    id?: string;
    content?: string;
    created_at?: string;
    sender?: { id?: number | string; username?: string; identity?: { badges?: { type?: string }[] } };
  } | null;
  if (!m?.sender?.id || !m.sender.username || typeof m.content !== 'string') return null;
  return {
    id: m.id ? String(m.id) : null,
    kickId: String(m.sender.id),
    username: m.sender.username,
    text: m.content,
    at: Date.parse(m.created_at ?? '') || Date.now(),
    badges: (m.sender.identity?.badges ?? []).map((b) => String(b.type ?? '')).filter(Boolean),
  };
}

const SOCKET_SUB = 'App\\Events\\SubscriptionEvent';
const SOCKET_GIFT = 'App\\Events\\GiftedSubscriptionsEvent';

/** A sub or a batch of gifted subs, as the chat socket tells it. */
function subFromSocket(event: string, raw: unknown) {
  const d = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { username?: string; gifter_username?: string; gifted_usernames?: unknown } | null;
  if (!d) return;
  if (event === SOCKET_SUB) {
    if (typeof d.username === 'string' && d.username) emitSub({ kind: 'sub', username: d.username, count: 1, giftees: [] });
    return;
  }
  const giftees = Array.isArray(d.gifted_usernames) ? d.gifted_usernames.filter((g): g is string => typeof g === 'string' && g.length > 0) : [];
  // An anonymous gift has no name to pay.
  if (typeof d.gifter_username === 'string' && d.gifter_username && giftees.length > 0) emitSub({ kind: 'gift', username: d.gifter_username, count: giftees.length, giftees });
}

async function connect(run: number) {
  if (run !== st.run) return;
  if (typeof WebSocket === 'undefined') {
    st.socketState = 'off';
    st.socketError = 'This Node version has no WebSocket (22 or newer is needed). Chat can still arrive by webhook.';
    return;
  }
  st.socketState = 'connecting';
  try {
    const channel = await channelInfo();
    if (run !== st.run) return;
    if (!channel?.chatroomId) return retry(run, st.channelError || 'The chatroom could not be found.');
    const { key, cluster } = await pusherKey();
    if (run !== st.run) return;

    const ws = new WebSocket(`wss://ws-${cluster}.pusher.com/app/${key}?protocol=7&client=js&version=8.4.0&flash=false`);
    st.socket = ws;
    const room = `chatrooms.${channel.chatroomId}.v2`;

    ws.addEventListener('open', () => {
      if (run !== st.run) return ws.close();
      st.lastFrameAt = Date.now();
      ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: room } }));
    });

    ws.addEventListener('message', (ev) => {
      if (run !== st.run) return;
      st.lastFrameAt = Date.now();
      try {
        const frame = JSON.parse(String(ev.data)) as { event?: string; data?: unknown };
        if (frame.event === 'pusher_internal:subscription_succeeded') {
          st.socketState = 'open';
          st.socketError = '';
          st.failures = 0;
        } else if (frame.event === 'pusher:error') {
          const d = (typeof frame.data === 'string' ? JSON.parse(frame.data) : frame.data) as { code?: number; message?: string } | null;
          // 4000 to 4099: do not come back with the same key.
          if (d?.code && d.code >= 4000 && d.code < 4100) st.pusher = null;
          retry(run, `Kick's chat socket refused: ${d?.message ?? d?.code ?? 'unknown error'}`);
        } else if (frame.event === 'App\\Events\\ChatMessageEvent') {
          const msg = messageFromSocket(frame.data);
          if (msg) emitChat(msg);
        } else if (frame.event === SOCKET_SUB || frame.event === SOCKET_GIFT) {
          subFromSocket(frame.event, frame.data);
        }
      } catch {
        // a frame that is not JSON is not a chat message
      }
    });

    ws.addEventListener('close', () => {
      if (st.socket === ws) retry(run, 'The chat socket closed.');
    });
    ws.addEventListener('error', () => {
      if (st.socket === ws) retry(run, 'The chat socket could not connect.');
    });

    const beat = () => {
      if (run !== st.run || st.socket !== ws) return;
      if (Date.now() - st.lastFrameAt > QUIET_MS) return retry(run, 'The chat socket went quiet.');
      try {
        ws.send(JSON.stringify({ event: 'pusher:ping', data: {} }));
      } catch {
        return retry(run, 'The chat socket stopped answering.');
      }
      later(run, PING_MS, beat);
    };
    later(run, PING_MS, beat);
  } catch (err) {
    retry(run, say(err));
  }
}

/* ---------------------------------------------------------------- webhook */

/** What the site asks Kick to send to the app's webhook address: chat, and subs of every kind. */
const WEBHOOK_EVENTS = ['chat.message.sent', 'channel.subscription.new', 'channel.subscription.renewal', 'channel.subscription.gifts'];

const HOOK_TABLE = 'kickHook';
type Hook = State['webhook'];
const noHook = (): Hook => ({ subscribed: false, error: '', lastAt: null, checkedAt: null });

// What this copy of the site remembers about the saved webhook state. Kept
// apart from `st`: a server already running when this was added has none.
const hookHolder = globalThis as typeof globalThis & { __shmekuKickHook?: { nextCheckAt: number; savedLastAt: number } };
const hk = (hookHolder.__shmekuKickHook ??= { nextCheckAt: 0, savedLastAt: 0 });

/** Every hour on a server that stays up. */
async function ensureSubscription(run: number) {
  if (run !== st.run) return;
  later(run, SUBSCRIPTION_CHECK_MS, () => void ensureSubscription(run));
  await checkSubscription();
}

/**
 * On a serverless host, called as requests come in: once an hour, one copy of
 * the site checks that Kick is still subscribed. `force` checks now.
 */
export async function hookTick(force = false): Promise<void> {
  if (!serverless() || !channelSlug()) return;
  const now = Date.now();
  if (!force && now < hk.nextCheckAt) return;
  hk.nextCheckAt = now + 5 * 60_000;
  let mine = false;
  // Whoever writes the time first makes the check; the others see it and wait for the next hour.
  const saved = await update<Hook>(
    HOOK_TABLE,
    (h) => {
      mine = force || !h.checkedAt || now - h.checkedAt >= SUBSCRIPTION_CHECK_MS;
      return mine ? { ...h, checkedAt: now } : h;
    },
    noHook(),
  );
  hk.nextCheckAt = (saved.checkedAt ?? now) + SUBSCRIPTION_CHECK_MS;
  if (!mine) return;
  st.webhook = { ...saved };
  await checkSubscription();
  const { subscribed, error } = st.webhook;
  await update<Hook>(HOOK_TABLE, (h) => ({ ...h, subscribed, error }), noHook());
}

/** Ask Kick to send this channel's chat and subs to the app's webhook address. */
async function checkSubscription() {
  st.webhook.checkedAt = Date.now();
  try {
    const token = await appToken();
    if (!token) {
      st.webhook = { ...st.webhook, subscribed: false, error: 'KICK_CLIENT_ID and KICK_CLIENT_SECRET are not set.' };
      return;
    }
    const channel = await channelInfo();
    if (!channel?.broadcasterId) {
      st.webhook = { ...st.webhook, subscribed: false, error: st.channelError || 'The channel owner could not be found.' };
      return;
    }
    const auth = { Authorization: `Bearer ${token}` };
    const list = (await getJson(`${API}/events/subscriptions?broadcaster_user_id=${channel.broadcasterId}`, { headers: auth })) as {
      data?: { event?: string; broadcaster_user_id?: number | string }[];
    };
    const have = new Set((list.data ?? []).filter((s) => String(s.broadcaster_user_id) === channel.broadcasterId).map((s) => s.event));
    const ask = (names: string[]) =>
      getJson(`${API}/events/subscriptions`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'webhook', broadcaster_user_id: Number(channel.broadcasterId), events: names.map((name) => ({ name, version: 1 })) }),
      });
    // Chat is asked for on its own, so that Kick refusing the subs cannot cost the site its chat.
    const [chatEvent, ...subEvents] = WEBHOOK_EVENTS;
    if (!have.has(chatEvent)) await ask([chatEvent]);
    const missing = subEvents.filter((name) => !have.has(name));
    let subsError = '';
    if (missing.length > 0) {
      try {
        await ask(missing);
      } catch (err) {
        subsError = `Chat is subscribed, but Kick refused the sub events: ${say(err)}`;
      }
    }
    st.webhook = { ...st.webhook, subscribed: true, error: subsError };
  } catch (err) {
    st.webhook = { ...st.webhook, subscribed: false, error: say(err) };
  }
}

async function kickPublicKey(force = false): Promise<string | null> {
  // After a failed check the key is fetched again, but not more than every five minutes.
  if (st.publicKey && (!force || Date.now() - st.publicKey.at < 5 * 60_000)) return st.publicKey.pem;
  try {
    const body = (await getJson(`${API}/public-key`)) as { data?: { public_key?: string } };
    const pem = body.data?.public_key;
    if (pem) st.publicKey = { pem, at: Date.now() };
  } catch (err) {
    console.error('[kick] could not fetch the webhook public key:', say(err));
  }
  return st.publicKey?.pem ?? null;
}

function signedBy(pem: string, signed: string, signature: string) {
  try {
    return createVerify('RSA-SHA256').update(signed).verify(pem, signature, 'base64');
  } catch {
    return false;
  }
}

/** POST /api/kick/webhook. Only a body Kick signed is believed. */
export async function handleWebhook(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const id = req.headers.get('kick-event-message-id') ?? '';
  const stamp = req.headers.get('kick-event-message-timestamp') ?? '';
  const signature = req.headers.get('kick-event-signature') ?? '';
  const type = req.headers.get('kick-event-type') ?? '';
  const raw = await req.text();
  if (!id || !stamp || !signature || raw.length > 64_000) return json(400, { error: 'Not a Kick event.' });

  const signed = `${id}.${stamp}.${raw}`;
  let pem = await kickPublicKey();
  let ok = pem ? signedBy(pem, signed, signature) : false;
  if (!ok) {
    // Kick may have changed its key.
    pem = await kickPublicKey(true);
    ok = pem ? signedBy(pem, signed, signature) : false;
  }
  if (!ok) return json(401, { error: 'Bad signature.' });

  // A signed event can still be an old one played back.
  const sentAt = Date.parse(stamp);
  if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > WEBHOOK_MAX_AGE_MS) return json(200, { ok: true, ignored: 'old' });

  st.webhook.lastAt = Date.now();
  if (serverless() && Date.now() - hk.savedLastAt >= 60_000) {
    hk.savedLastAt = Date.now();
    const lastAt = hk.savedLastAt;
    background(update<Hook>(HOOK_TABLE, (h) => ({ ...h, lastAt }), noHook()).catch((err) => console.error('[kick] could not note the webhook event:', say(err))));
  }
  if (type.startsWith('channel.subscription.')) {
    try {
      const e = JSON.parse(raw) as {
        broadcaster?: { user_id?: number | string };
        subscriber?: { username?: string; is_anonymous?: boolean };
        gifter?: { username?: string; is_anonymous?: boolean };
        giftees?: { username?: string }[];
      };
      const channel = await channelInfo();
      const ours = !channel?.broadcasterId || String(e.broadcaster?.user_id ?? '') === channel.broadcasterId;
      if (ours && type === 'channel.subscription.gifts') {
        const giftees = (e.giftees ?? []).map((g) => g.username ?? '').filter(Boolean);
        // An anonymous gift has no name to pay.
        if (e.gifter?.username && !e.gifter.is_anonymous && giftees.length > 0) emitSub({ kind: 'gift', username: e.gifter.username, count: giftees.length, giftees });
      } else if (ours && (type === 'channel.subscription.new' || type === 'channel.subscription.renewal')) {
        if (e.subscriber?.username && !e.subscriber.is_anonymous) emitSub({ kind: 'sub', username: e.subscriber.username, count: 1, giftees: [] });
      }
    } catch {
      // signed, but not a shape we know: acknowledge it so Kick does not retry
    }
    return json(200, { ok: true });
  }
  if (type !== 'chat.message.sent') return json(200, { ok: true });

  try {
    const e = JSON.parse(raw) as {
      message_id?: string;
      content?: string;
      created_at?: string;
      broadcaster?: { user_id?: number | string };
      sender?: { user_id?: number | string; username?: string; is_anonymous?: boolean; profile_picture?: string; identity?: { badges?: { type?: string }[] } };
    };
    const channel = await channelInfo();
    const ours = !channel?.broadcasterId || String(e.broadcaster?.user_id ?? '') === channel.broadcasterId;
    if (ours && e.sender?.user_id && e.sender.username && !e.sender.is_anonymous && typeof e.content === 'string') {
      const picture = e.sender.profile_picture;
      emitChat({
        id: e.message_id ? String(e.message_id) : id,
        kickId: String(e.sender.user_id),
        username: e.sender.username,
        text: e.content,
        at: Date.parse(e.created_at ?? '') || sentAt,
        badges: (e.sender.identity?.badges ?? []).map((b) => String(b.type ?? '')).filter(Boolean),
        avatar: typeof picture === 'string' && picture.startsWith('https://') && picture.length <= 400 ? picture : null,
      });
    }
  } catch {
    // signed, but not a shape we know: acknowledge it so Kick does not retry
  }
  return json(200, { ok: true });
}

/* ------------------------------------------------------------------ start */

/** Start listening, once per server process. Safe to call again. */
export function ensureChat() {
  // No socket can be kept open there: chat comes by webhook, and `hookTick` keeps Kick subscribed.
  if (serverless()) return;
  if (st.started) return;
  st.started = true;
  const run = st.run;
  if (!channelSlug()) {
    st.socketError = 'No Kick channel is set (KICK_CHANNEL).';
    return;
  }
  void connect(run);
  void ensureSubscription(run);
}

/** Drop the socket and everything remembered about the channel, and start again. */
export function restartChat() {
  if (serverless()) {
    st.channel = null;
    st.appToken = null;
    background(hookTick(true).catch((err) => console.error('[kick] could not check the webhook:', say(err))));
    return;
  }
  st.run += 1;
  for (const t of st.timers) clearTimeout(t);
  st.timers = [];
  try {
    st.socket?.close();
  } catch {
    // already closed
  }
  st.socket = null;
  st.socketState = 'off';
  st.socketError = '';
  st.failures = 0;
  st.channel = null;
  st.pusher = null;
  st.started = false;
  ensureChat();
}

export async function chatStatus() {
  if (serverless()) {
    // The owner's id is all the webhook needs; looking it up here is what fills in the channel line.
    await channelInfo().catch(() => null);
    const hook = await read<Hook>(HOOK_TABLE, noHook()).catch(() => noHook());
    return {
      channel: channelSlug(),
      chatroomId: st.channel?.chatroomId ?? null,
      broadcasterId: st.channel?.broadcasterId ?? null,
      channelError: st.channelError,
      /** How chat reaches the site: by Kick's webhook alone. */
      mode: 'webhook' as const,
      socket: 'off' as const,
      socketError: '',
      webhook: { ...hook },
    };
  }
  return {
    channel: channelSlug(),
    chatroomId: st.channel?.chatroomId ?? null,
    broadcasterId: st.channel?.broadcasterId ?? null,
    channelError: st.channelError,
    /** How chat reaches the site: the socket, with the webhook as its backup. */
    mode: 'socket' as const,
    socket: st.socketState,
    socketError: st.socketError,
    webhook: { ...st.webhook },
  };
}
