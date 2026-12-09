'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import { Card, Field, Loading, Problem, count, useAction, useLoad, when } from './ui';

/**
 * The chat bot: whether the site can hear the Kick chat, which account it
 * talks as, the addresses the Kick app has to know, and a way to try a
 * command without going live.
 */

type Status = {
  chat: {
    channel: string;
    chatroomId: string | null;
    broadcasterId: string | null;
    channelError: string;
    /** 'webhook' on a host that cannot keep a chat socket open: Kick's webhook is then the only way in. */
    mode?: 'socket' | 'webhook';
    socket: 'off' | 'connecting' | 'open' | 'waiting';
    socketError: string;
    webhook: { subscribed: boolean; error: string; lastAt: number | null; checkedAt: number | null };
  };
  seen: { total: number; lastAt: number | null };
  bot: {
    appReady: boolean;
    connected: boolean;
    username: string | null;
    connectedAt: number | null;
    connectedBy: string | null;
    error: string;
    lastSentAt: number | null;
  };
  urls: { login: string; bot: string; webhook: string };
  local: boolean;
};

const API = '/api/admin/kick';

const COMMANDS = [
  { command: '!call sweet bonanza', does: 'Adds that slot to the slot-call queue, or changes the viewer’s waiting call.', needs: 'Calls are open (Slot Calls)' },
  { command: '!guess 1250', does: 'Guesses the final balance of the bonus hunt, or changes the viewer’s guess.', needs: 'A hunt is collecting, with guessing on' },
  { command: '!join gates of olympus', does: 'Enters the slot battle with that slot, or changes the viewer’s slot.', needs: 'A battle is taking entries' },
  { command: '!bingo le bandit', does: 'Enters slot bingo with that slot, or changes the viewer’s slot.', needs: 'A bingo is taking entries or being played' },
  { command: '!crew sweet bonanza', does: 'Enters the provider battle with that slot, or changes the viewer’s slot. The slot has to be in the slot list: its provider sets the crew.', needs: 'A provider battle is taking entries' },
  { command: '!berries', does: 'The bot answers with how many Berries the viewer has.', needs: 'A bot account is connected' },
];

export function Bot() {
  const { data, error, reload } = useLoad<Status>(`${API}/status`);
  const action = useAction();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Kick sends the admin back to /admin?tab=bot with how the connect went.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const failed = q.get('bot_error');
    if (failed) setNotice({ ok: false, text: failed });
    else if (q.get('bot_connected')) setNotice({ ok: true, text: 'The bot account is connected.' });
    if (failed || q.get('bot_connected')) window.history.replaceState(null, '', '/admin?tab=bot');
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5000);
    return () => clearInterval(id);
  }, [reload]);

  if (!data) return error ? <Problem text={error} /> : <Loading />;
  const { chat, bot, seen, urls, local } = data;
  const post = (route: string, body: unknown = {}, done?: string) =>
    action.run(async () => {
      setNotice(null);
      await api(`${API}/${route}`, body);
      if (done) setNotice({ ok: true, text: done });
      await reload();
    });

  const byWebhook = chat.mode === 'webhook';
  const socketWords = { open: 'Connected', connecting: 'Connecting', waiting: 'Trying again shortly', off: 'Off' }[chat.socket];

  return (
    <>
      <p className="adm-intro">
        The site listens to the Kick chat and answers commands. To talk back (confirm a call, announce a winner) it needs a Kick account to
        speak as: connect one below. Listening works without it.
      </p>

      {notice && <p className={notice.ok ? 'adm-ok' : 'adm-error'}>{notice.text}</p>}
      <Problem text={action.error} />

      <Card
        title="Listening to Chat"
        aside={
          <button type="button" className="adm-btn" disabled={action.busy} onClick={() => post('reconnect', {}, byWebhook ? 'Checking the webhook with Kick.' : 'Reconnecting to chat.')}>
            {byWebhook ? 'Check Now' : 'Reconnect'}
          </button>
        }
      >
        <ul className="adm-checks">
          <li data-ok={(chat.channel && (chat.chatroomId || (byWebhook && chat.broadcasterId))) || undefined}>
            Channel: {chat.channel ? <b>kick.com/{chat.channel}</b> : 'not set'}
            {chat.channelError && <span className="adm-quiet"> ({chat.channelError})</span>}
          </li>
          {!byWebhook && (
            <li data-ok={chat.socket === 'open' || undefined}>
              Chat connection: {socketWords}
              {chat.socketError && <span className="adm-quiet"> ({chat.socketError})</span>}
            </li>
          )}
          <li data-ok={chat.webhook.subscribed || undefined}>
            Kick webhook{byWebhook ? '' : ' (the official backup)'}: {chat.webhook.subscribed ? 'subscribed' : 'not subscribed'}
            {chat.webhook.lastAt ? `, last event ${when(chat.webhook.lastAt)}` : ''}
            {!chat.webhook.subscribed && chat.webhook.error && <span className="adm-quiet"> ({chat.webhook.error})</span>}
            {local && <span className="adm-quiet"> Kick cannot reach a site on localhost, so here only the chat connection is used.</span>}
          </li>
        </ul>
        <p className="adm-quiet cl-gap">
          {byWebhook
            ? 'On this host chat reaches the site by the webhook alone. Kick is asked to keep sending it once an hour.'
            : seen.total ? `${count(seen.total)} chat ${seen.total === 1 ? 'message' : 'messages'} heard since the server started, the last ${when(seen.lastAt)}.` : 'No chat messages heard since the server started.'}
        </p>
      </Card>

      <Card title="The Account the Bot Talks As">
        {bot.connected ? (
          <>
            <p>
              Talking as <b>{bot.username}</b>
              <span className="adm-quiet">
                , connected {when(bot.connectedAt)}
                {bot.connectedBy ? ` by ${bot.connectedBy}` : ''}
                {bot.lastSentAt ? `. Last message sent ${when(bot.lastSentAt)}` : ''}.
              </span>
            </p>
            {bot.error && <p className="adm-error">{bot.error}</p>}
            <div className="adm-form-actions">
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy} onClick={() => post('bot/test', {}, 'Sent. Look for it in chat.')}>
                Send a test message
              </button>
              <a className="adm-btn" href={`${API}/bot/connect`}>
                Connect a different account
              </a>
              <button
                type="button"
                className="adm-btn adm-btn--danger"
                disabled={action.busy}
                onClick={() => window.confirm(`Disconnect ${bot.username}? The bot stops talking in chat until an account is connected again.`) && post('bot/disconnect', {}, 'Disconnected.')}
              >
                Disconnect
              </button>
            </div>
          </>
        ) : bot.appReady ? (
          <>
            <p className="adm-quiet">
              No account is connected, so the bot hears commands but says nothing. Kick will ask whichever account is logged in on kick.com in
              this browser. To use a separate bot account, log in to kick.com as that account first, then press Connect. Give it moderator
              in the channel so its messages are never slowed or filtered.
            </p>
            <div className="adm-form-actions">
              <a className="adm-btn adm-btn--go" href={`${API}/bot/connect`}>
                Connect a Kick account
              </a>
            </div>
          </>
        ) : (
          <p className="adm-quiet">
            Put <code>SESSION_SECRET</code>, <code>KICK_CLIENT_ID</code> and <code>KICK_CLIENT_SECRET</code> in the server&apos;s <code>.env</code> and
            restart it. Then an account can be connected here.
          </p>
        )}
      </Card>

      <Card title="What the Kick App Needs">
        <p className="adm-quiet">
          On kick.com, under Settings, Developer, the app must list these addresses exactly. They are worked out from the address this page was
          opened on, so open the admin on the live site to see the live ones.
        </p>
        <dl className="cl-urls">
          <dt>Redirect URL, for logging in</dt>
          <dd>
            <code>{urls.login}</code>
          </dd>
          <dt>Redirect URL, for connecting the bot account</dt>
          <dd>
            <code>{urls.bot}</code>
          </dd>
          <dt>Webhook URL, with webhooks switched on</dt>
          <dd>{local ? <span className="adm-quiet">Not for localhost: use the live site&apos;s address ending in /api/kick/webhook.</span> : <code>{urls.webhook}</code>}</dd>
          <dt>Permissions (scopes)</dt>
          <dd>
            <code>user:read</code> <code>chat:write</code> <code>events:subscribe</code>
          </dd>
        </dl>
      </Card>

      <Card title="Chat Commands">
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>A Viewer Types</th>
                <th>What Happens</th>
                <th>Works While</th>
              </tr>
            </thead>
            <tbody>
              {COMMANDS.map((c) => (
                <tr key={c.command}>
                  <td>
                    <code>{c.command}</code>
                  </td>
                  <td>{c.does}</td>
                  <td>{c.needs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <TryCommand />
    </>
  );
}

/** Run a chat line as if a viewer had typed it: for checking a command without going live. */
function TryCommand() {
  const action = useAction();
  const [name, setName] = useState('TestViewer');
  const [line, setLine] = useState('!call sweet bonanza');
  const [sent, setSent] = useState('');

  async function run(e: FormEvent) {
    e.preventDefault();
    setSent('');
    if (await action.run(() => api(`${API}/try`, { name, text: line }))) setSent(`Ran "${line}" as ${name}. Check the section it belongs to.`);
  }

  return (
    <Card title="Try a Command">
      <p className="adm-quiet">
        Runs a line exactly as if that viewer had typed it in chat. Nothing is sent to Kick, but it is a real call, guess or entry: delete it
        afterwards.
      </p>
      <form className="adm-form adm-form--row" onSubmit={run}>
        <Field label="As the viewer">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={25} autoComplete="off" spellCheck={false} required />
        </Field>
        <Field label="Chat line">
          <input value={line} onChange={(e) => setLine(e.target.value)} maxLength={200} autoComplete="off" spellCheck={false} required />
        </Field>
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn" disabled={action.busy}>
            Run it
          </button>
        </div>
      </form>
      {sent && <p className="adm-ok cl-gap">{sent}</p>}
      <Problem text={action.error} />
    </Card>
  );
}
