import 'server-only';

import { chatSeen, emitChat, emitSub } from '../chatbus';
import { InputError, json, needPost, newId, text, whole, type Handler } from '../http';
import { botStatus, disconnectBot, finishBotConnect, sendChatNow, startBotConnect } from './bot';
import { chatStatus, ensureChat, restartChat } from './chat';

/**
 * The chat bot's own routes. (Kick's webhook, POST /api/kick/webhook, is
 * answered in ../api.ts before anything else: it needs the body unparsed.)
 *
 *   GET  /api/kick/bot/callback            Kick sends the admin back here
 *   GET  /api/admin/kick/status            the listener, the bot account, the URLs the Kick app needs
 *   POST /api/admin/kick/reconnect         drop the chat socket and start again (on a serverless host: check the webhook now)
 *   GET  /api/admin/kick/bot/connect       send the admin to Kick to approve the bot account
 *   POST /api/admin/kick/bot/disconnect
 *   POST /api/admin/kick/bot/test          { text? }   say one line in chat and report what Kick answered
 *   POST /api/admin/kick/try               { name, text }   run a chat line as if a viewer had typed it
 *                                          { name, sub: true }   or a sub, as if that viewer had subscribed
 *                                          { name, gift: 5 }     or that many gifted subs from them
 *
 * /api/admin/* is admins only (see ../api.ts): mods do not get these.
 */

export const handleKick: Handler = async (ctx) => {
  const { path, method, body, base } = ctx;

  if (path === '/api/kick/bot/callback') return finishBotConnect(ctx);
  if (!path.startsWith('/api/admin/kick/')) return null;
  const route = path.slice('/api/admin/kick/'.length);

  if (route === 'status' && method === 'GET') {
    ensureChat();
    return json(200, {
      chat: await chatStatus(),
      seen: chatSeen(),
      bot: await botStatus(),
      urls: { login: `${base}/api/auth/kick/callback`, bot: `${base}/api/kick/bot/callback`, webhook: `${base}/api/kick/webhook` },
      // Kick cannot reach a webhook on someone's own machine.
      local: /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(base),
    });
  }

  if (route === 'bot/connect' && method === 'GET') return startBotConnect(ctx);

  needPost(ctx);

  if (route === 'reconnect') {
    restartChat();
    return json(200, { ok: true });
  }

  if (route === 'bot/disconnect') {
    await disconnectBot(ctx.actor);
    return json(200, { ok: true });
  }

  if (route === 'bot/test') {
    const line = text(body.text, 'The message', 300, false) || 'The bot is connected and can talk in chat.';
    const problem = await sendChatNow(line);
    if (problem) throw new InputError(problem, 502);
    return json(200, { ok: true });
  }

  if (route === 'try') {
    const name = text(body.name, 'The viewer', 25);
    if (!/^[A-Za-z0-9_]{2,25}$/.test(name)) throw new InputError('Use a name made of letters, numbers and _.');
    // A sub or a gift, as if Kick had told the site of one: it is paid by the same rules as a real one.
    if (body.sub === true || body.gift !== undefined) {
      const count = body.gift === undefined ? 1 : whole(body.gift, 'Gifted subs', 1, 100);
      emitSub({ kind: body.gift === undefined ? 'sub' : 'gift', username: name, count, giftees: body.gift === undefined ? [] : Array.from({ length: count }, () => `try_${newId(4)}`) });
      return json(200, { ok: true });
    }
    const line = text(body.text, 'The chat line', 200);
    emitChat({ id: `try-${newId()}`, kickId: `try-${name.toLowerCase()}`, username: name, text: line, at: Date.now(), badges: [] });
    return json(200, { ok: true });
  }

  return json(404, { error: 'Not found.' });
};
