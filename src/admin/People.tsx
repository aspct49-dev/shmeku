'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import type { Activity, BerryEntry, Mod } from '@/lib/types';
import { Card, count, Field, Loading, Pill, Problem, useAction, useLoad, when } from './ui';

/* ---------------------------------------------------------------- berries */

type Row = { name: string; avatar: string | null; roobet: string | null; berries: number; earned: number; signedUp: boolean; lastSeen: number | null };

/** Give or take Berries by Kick name, and see who holds what. */
export function Berries() {
  const [q, setQ] = useState('');
  const players = useLoad<{ players: Row[]; total: number }>(`/api/admin/players?q=${encodeURIComponent(q)}`);
  const log = useLoad<{ log: BerryEntry[] }>('/api/admin/berries/log');
  const action = useAction();
  const [name, setName] = useState('');
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [done, setDone] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setDone('');
    const ok = await action.run(async () => {
      const res = await api<{ name: string; balance: number }>('/api/admin/berries', { name, delta: Number(delta), reason });
      setDone(`${res.name} now has ${count(res.balance)} Berries.`);
    });
    if (!ok) return;
    setDelta('');
    setReason('');
    void players.reload();
    void log.reload();
  }

  /** A Roobet name sits on one account only: this takes it off, so its real owner can add it. */
  async function freeRoobet(player: string, roobet: string) {
    if (!window.confirm(`Take the Roobet name ${roobet} off ${player}'s account?`)) return;
    setDone('');
    const ok = await action.run(() => api('/api/admin/players/roobet', { name: player }));
    if (ok) void players.reload();
  }

  return (
    <>
      <Card title="Give or Take Berries">
        <form className="adm-form" onSubmit={submit}>
          <Field label="Kick username">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={26} required spellCheck={false} />
          </Field>
          <Field label="Berries (a minus takes them away)">
            <input inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, ''))} placeholder="250" required />
          </Field>
          <Field label="Why (kept in the log)" wide>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={100} placeholder="Won the chat quiz" />
          </Field>
          <div className="adm-form-actions">
            <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy}>
              Apply
            </button>
            {done && <span className="adm-ok">{done}</span>}
          </div>
        </form>
        <Problem text={action.error} />
        <p className="adm-quiet">The viewer does not need an account yet: the Berries wait under that Kick name until they log in.</p>
      </Card>

      <ChatBerries
        onPaid={() => {
          void players.reload();
          void log.reload();
        }}
      />

      <Card
        title={players.data ? `Players (${count(players.data.total)})` : 'Players'}
        aside={<input className="adm-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a Kick or Roobet name" aria-label="Search players" />}
      >
        <Problem text={players.error} />
        {!players.data ? (
          <Loading />
        ) : players.data.players.length === 0 ? (
          <p className="adm-quiet">Nobody matches.</p>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Kick</th>
                  <th>Roobet</th>
                  <th>Berries</th>
                  <th>Earned</th>
                  <th>Last Seen</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {players.data.players.map((p) => (
                  <tr key={p.name}>
                    <td>
                      <b>{p.name}</b>
                    </td>
                    <td>{p.roobet ?? '–'}</td>
                    <td>{count(p.berries)}</td>
                    <td>{count(p.earned)}</td>
                    <td>{p.signedUp ? when(p.lastSeen) : 'Never logged in'}</td>
                    <td className="adm-row-actions">
                      <button type="button" className="adm-btn" onClick={() => setName(p.name)}>
                        Pick
                      </button>
                      {p.roobet && (
                        <button type="button" className="adm-btn" disabled={action.busy} onClick={() => freeRoobet(p.name, p.roobet!)}>
                          Free Roobet name
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Latest Changes">
        {!log.data ? (
          <Loading />
        ) : log.data.log.length === 0 ? (
          <p className="adm-quiet">No Berries have moved yet.</p>
        ) : (
          <ul className="adm-log">
            {log.data.log.slice(0, 40).map((l) => (
              <li key={l.id}>
                <time>{when(l.at)}</time>
                {l.kind === 'chat' || (l.kind === 'wager' && / players$/.test(l.kick)) ? (
                  // One line for half an hour of chat, or one look at Roobet: `kick` is how many were paid, `delta` what they got between them.
                  <span>
                    <b>{l.kick}</b> +{count(l.delta)} in all ({l.reason.charAt(0).toLowerCase() + l.reason.slice(1)})
                  </span>
                ) : (
                  <span>
                    <b>{l.kick}</b> {l.delta > 0 ? '+' : '−'}
                    {count(Math.abs(l.delta))} ({l.kind}
                    {l.reason ? `: ${l.reason}` : ''}) by {l.by}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

/* -------------------------------------------------------- earning berries */

type EarnSettings = {
  enabled: boolean;
  onlyLive: boolean;
  chatAmount: number;
  chatGapSeconds: number;
  chatDailyCap: number;
  hangAmount: number;
  hangIdleMinutes: number;
  subAmount: number;
  giftAmount: number;
  wagerAmount: number;
  wagerStep: number;
};
type Earn = {
  settings: EarnSettings;
  status: {
    live: boolean;
    liveCheckedAt: number | null;
    liveError: string;
    viewers: number;
    paid: { chat: number; hang: number; subs: number };
    owed: number;
    subsHeard: boolean;
    subsSeen: number;
    lastSub: { at: number; text: string } | null;
    bot: string | null;
    wager: { ready: boolean; linked: number; paid: number; checkedAt: number | null; error: string | null };
  };
};

/** The figures of the four rules, in the order they are set out. A rule set to 0 is switched off. */
const FIGURES = [
  { key: 'chatAmount', label: 'Chat: Berries per message' },
  { key: 'chatGapSeconds', label: 'Chat: seconds between paid messages' },
  { key: 'chatDailyCap', label: 'Chat: the most it pays a viewer in a day' },
  { key: 'hangAmount', label: 'Hanging out: Berries per hour' },
  { key: 'hangIdleMinutes', label: 'Hanging out: longest silence, in minutes' },
  { key: 'subAmount', label: 'Berries per sub' },
  { key: 'giftAmount', label: 'Berries per gifted sub' },
  { key: 'wagerAmount', label: 'Roobet wagers: Berries per payout' },
  { key: 'wagerStep', label: 'Roobet wagers: dollars wagered for each payout' },
] as const;
type Figure = (typeof FIGURES)[number]['key'];
type EarnDraft = { enabled: boolean; onlyLive: boolean } & Record<Figure, string>;

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const people = (n: number) => (n === 1 ? '1 viewer' : `${count(n)} viewers`);
const berryWord = (n: number) => (n === 1 ? '1 Berry' : `${count(n)} Berries`);
const draftOf = (s: EarnSettings): EarnDraft => ({
  enabled: s.enabled,
  onlyLive: s.onlyLive,
  chatAmount: String(s.chatAmount),
  chatGapSeconds: String(s.chatGapSeconds),
  chatDailyCap: String(s.chatDailyCap),
  hangAmount: String(s.hangAmount),
  hangIdleMinutes: String(s.hangIdleMinutes),
  subAmount: String(s.subAmount),
  giftAmount: String(s.giftAmount),
  wagerAmount: String(s.wagerAmount),
  wagerStep: String(s.wagerStep),
});

/** How viewers earn Berries on stream: a message, an hour in chat, a sub. The switch, the figures, and what it has paid today. */
function ChatBerries({ onPaid }: { onPaid: () => void }) {
  const { data, setData, error, reload } = useLoad<Earn>('/api/admin/earn');
  const action = useAction();
  const [draft, setDraft] = useState<EarnDraft | null>(null);
  const [done, setDone] = useState('');
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;

  // The form starts as what is saved; after that it is the admin's to edit.
  useEffect(() => {
    if (data && !draft) setDraft(draftOf(data.settings));
  }, [data, draft]);

  // The status moves on its own (viewers chat, Berries are written down): look again every 20 s.
  useEffect(() => {
    const t = setInterval(() => void reload(), 20_000);
    return () => clearInterval(t);
  }, [reload]);

  // Berries written to the ledger while the panel was open: the players and the log changed too.
  const written = data ? data.status.paid.chat + data.status.paid.hang + data.status.paid.subs - data.status.owed : null;
  const seenWritten = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (written === null) return;
    if (seenWritten.current !== undefined && seenWritten.current !== written) paidRef.current();
    seenWritten.current = written;
  }, [written]);

  if (!data || !draft) return <Card title="Earning Berries">{error ? <Problem text={error} /> : <Loading />}</Card>;

  const { settings, status } = data;
  const saved = draftOf(settings);
  const set = (patch: Partial<EarnDraft>) => {
    setDone('');
    setDraft((cur) => (cur ? { ...cur, ...patch } : cur));
  };
  const unsaved = (Object.keys(saved) as (keyof EarnDraft)[]).some((k) => draft[k] !== saved[k]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setDone('');
    if (!draft) return;
    const body: Record<string, boolean | number> = { enabled: draft.enabled, onlyLive: draft.onlyLive };
    for (const { key } of FIGURES) body[key] = Number(draft[key]);
    const ok = await action.run(async () => {
      const res = await api<Earn>('/api/admin/earn', body);
      setData(res);
      setDraft(draftOf(res.settings));
    });
    if (ok) setDone('Saved.');
  }

  const waiting = settings.enabled && settings.onlyLive && !status.live;
  const today = status.paid.chat + status.paid.hang + status.paid.subs;

  return (
    <Card title="Earning Berries" aside={<Pill tone={settings.enabled && !waiting ? 'ok' : 'off'}>{!settings.enabled ? 'Off' : waiting ? 'On, waiting for the stream' : 'On, paying'}</Pill>}>
      <p className="adm-quiet">
        Viewers earn for a message, for every hour they stay in chat, for a sub or a gifted sub, and for what they wager on Roobet under the code. Set a figure to 0 to switch
        that rule off. The bot&apos;s account and the streamer&apos;s are never paid, and a day ends at midnight UTC.
      </p>
      <form className="adm-form" onSubmit={save}>
        <label className="adm-check">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Viewers earn Berries on stream
        </label>
        {FIGURES.map(({ key, label }) => (
          <Field key={key} label={label}>
            <input inputMode="numeric" value={draft[key]} onChange={(e) => set({ [key]: e.target.value.replace(/\D/g, '') })} required />
          </Field>
        ))}
        <label className="adm-check">
          <input type="checkbox" checked={draft.onlyLive} onChange={(e) => set({ onlyLive: e.target.checked })} />
          Chat and hanging out pay only while the stream is live
        </label>
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy || !unsaved}>
            Save
          </button>
          {done && (
            <span className="adm-ok" role="status">
              {done}
            </span>
          )}
        </div>
      </form>
      <Problem text={action.error || error} />

      <ul className="adm-earn-status">
        <li data-ok={status.live || undefined}>
          {status.liveError
            ? `Kick could not be asked whether the stream is live (${status.liveError}), so it counts as offline.`
            : status.live
              ? 'The stream is live.'
              : 'The stream is offline.'}
          {status.liveCheckedAt ? ` Checked at ${clock(status.liveCheckedAt)}.` : ''}
        </li>
        <li data-ok={today > 0 || undefined}>
          {today === 0
            ? 'Nothing has been earned today.'
            : `Today: ${berryWord(status.paid.chat)} for messages and ${berryWord(status.paid.hang)} for hanging out, to ${people(status.viewers)}; ${berryWord(status.paid.subs)} for subs and gifts.`}
          {status.owed > 0 ? ` ${berryWord(status.owed)} of that ${status.owed === 1 ? 'is' : 'are'} written down within the minute.` : ''}
          {!settings.enabled ? ' Nothing is paid while this is off.' : ''}
        </li>
        <li data-ok={status.subsHeard || undefined}>
          {status.subsHeard
            ? status.lastSub
              ? `Last sub paid at ${clock(status.lastSub.at)}: ${status.lastSub.text}`
              : 'Subs and gifted subs on Kick are being listened for. None has come in since the server started.'
            : 'Kick chat is not connected, so a sub cannot be heard. See Chat Bot.'}
        </li>
        <li data-ok={(status.wager.ready && !status.wager.error && settings.wagerAmount > 0) || undefined}>
          {settings.wagerAmount === 0
            ? 'Wagers on Roobet earn nothing while that figure is 0.'
            : !status.wager.ready
              ? 'The Roobet token is not set, so wagers cannot be read and earn nothing.'
              : status.wager.error
                ? `Roobet could not be read at ${status.wager.checkedAt ? clock(status.wager.checkedAt) : 'the last try'} (${status.wager.error}). It is tried again every 10 minutes.`
                : `Wagers: ${berryWord(status.wager.paid)} paid this month. ${status.wager.linked === 1 ? '1 player has' : `${count(status.wager.linked)} players have`} a Roobet name on their account; a player is paid for what they wager after adding it. Roobet is read every 10 minutes${status.wager.checkedAt ? `, last at ${clock(status.wager.checkedAt)}` : ''}.`}
        </li>
        <li data-ok={Boolean(status.bot) || undefined}>
          {status.bot
            ? `${status.bot} answers !berries in chat with the viewer's balance, once per viewer every 30 seconds.`
            : 'No bot account is connected, so !berries in chat gets no answer. Connect one under Chat Bot.'}
        </li>
      </ul>
    </Card>
  );
}

/* ------------------------------------------------------------------- team */

/** Who may use the panel, and what they did with it. */
export function Team() {
  const mods = useLoad<{ mods: Mod[]; admins: string[] }>('/api/admin/mods');
  const activity = useLoad<{ activity: Activity[] }>('/api/admin/activity');
  const action = useAction();
  const [name, setName] = useState('');

  const change = async (body: unknown) => {
    const ok = await action.run(async () => mods.setData(await api<{ mods: Mod[]; admins: string[] }>('/api/admin/mods', body)));
    if (ok) void activity.reload();
    return ok;
  };

  return (
    <>
      <Card title="Mods">
        <p className="adm-quiet">
          A mod can deliver or reject shop orders and run bonus hunts and battles. Shop items, Berries and this list stay with admins
          {mods.data?.admins.length ? ` (${mods.data.admins.join(', ')})` : ''}, who are set in the server&apos;s .env.
        </p>
        <form
          className="adm-form adm-form--row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await change({ add: name })) setName('');
          }}
        >
          <Field label="Kick username">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={26} required spellCheck={false} />
          </Field>
          <div className="adm-form-actions">
            <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy}>
              Make a mod
            </button>
          </div>
        </form>
        <Problem text={mods.error || action.error} />
        {mods.data && mods.data.mods.length > 0 && (
          <ul className="adm-log">
            {mods.data.mods.map((m) => (
              <li key={m.kick}>
                <span>
                  <b>{m.name}</b>, added by {m.addedBy} on {when(m.at)}
                </span>
                <button type="button" className="adm-btn" disabled={action.busy} onClick={() => change({ remove: m.kick })}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Activity">
        {!activity.data ? (
          <Loading />
        ) : activity.data.activity.length === 0 ? (
          <p className="adm-quiet">Nothing has been changed yet.</p>
        ) : (
          <ul className="adm-log">
            {activity.data.activity.map((a) => (
              <li key={a.id}>
                <time>{when(a.at)}</time>
                <span>
                  <b>{a.actor}</b>: {a.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
