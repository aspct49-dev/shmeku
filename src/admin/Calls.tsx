'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import { SlotPicker, SlotThumb } from '@/components/SlotPicker';
import { formatMult } from '@/lib/bracket';
import { formatMoney } from '@/lib/format';
import type { SlotCall, SlotCalls } from '@/lib/types';
import { Card, Field, Loading, Pill, Problem, useAction, useLoad, when } from './ui';

/**
 * Slot calls. Open them, and viewers queue slots with `!call <slot>` in chat
 * (or on the site's Slot calls page). Work down the queue: play the next one,
 * type what it paid, move on. The list refreshes by itself while calls come in.
 */

const API = '/api/admin/calls';
const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });

export function Calls() {
  const { data, setData, error, reload } = useLoad<SlotCalls>(API);
  const action = useAction();
  // The bet usually stays the same from one call to the next, so it outlives the call.
  const [bet, setBet] = useState('');

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5000);
    return () => clearInterval(id);
  }, [reload]);

  if (!data) return error ? <Problem text={error} /> : <Loading />;

  const send = (route: string, body: unknown = {}) => action.run(async () => setData(await api<SlotCalls>(`${API}/${route}`, body)));
  const playing = data.calls.find((c) => c.status === 'playing') ?? null;
  const waiting = data.calls.filter((c) => c.status === 'waiting');
  const finished = data.calls.filter((c) => c.status === 'done' || c.status === 'skipped').sort((a, b) => (b.doneAt ?? b.at) - (a.doneAt ?? a.at));

  return (
    <>
      <p className="adm-intro">
        Viewers ask for a slot with <b>!call</b> and its name in chat, or on the Slot Calls page. Each viewer has one call waiting at a time;
        calling again changes it. What they type is matched to Roobet&apos;s list, so &quot;!call sweet bon&quot; finds Sweet Bonanza, and so
        does a misspelt &quot;!call sweet bonnanza&quot;.
      </p>

      <Card
        title="Calls"
        aside={
          <span className="adm-card-tools">
            <Pill tone={data.open ? 'live' : 'off'}>{data.open ? 'Open' : 'Closed'}</Pill>
            <button type="button" className={`adm-btn${data.open ? '' : ' adm-btn--go'}`} disabled={action.busy} onClick={() => send('settings', { open: !data.open })}>
              {data.open ? 'Close calls' : 'Open calls'}
            </button>
          </span>
        }
      >
        <label className="adm-check">
          <input type="checkbox" checked={data.announce} disabled={action.busy} onChange={(e) => send('settings', { announce: e.target.checked })} />
          The bot talks about calls in chat: when they open and close, each call&apos;s place in the queue, what is playing and what it paid
        </label>
        <Problem text={action.error} />
      </Card>

      <Card
        title="Now Playing"
        aside={
          <span className="adm-card-tools">
            {waiting.length > 1 && (
              <button type="button" className="adm-btn" disabled={action.busy} title="Chance picks which call in the queue you play next" onClick={() => send('random')}>
                Roll random
              </button>
            )}
            <button type="button" className="adm-btn adm-btn--go" disabled={action.busy || (waiting.length === 0 && !playing)} onClick={() => send('next')}>
              {playing ? (waiting.length ? 'Finish and play the next' : 'Finish this one') : 'Play the next call'}
            </button>
          </span>
        }
      >
        {playing ? (
          <NowPlaying key={playing.id} call={playing} bet={bet} setBet={setBet} busy={action.busy} send={send} />
        ) : (
          <p className="adm-quiet">{waiting.length ? `Nothing is playing. ${waiting.length} waiting.` : 'Nothing is playing and the queue is empty.'}</p>
        )}
      </Card>

      <Card title={`Queue (${waiting.length})`}>
        {waiting.length === 0 ? (
          <p className="adm-quiet">{data.open ? 'No calls yet. They show here as chat sends them.' : 'Open calls to let viewers add to the queue, or add one yourself below.'}</p>
        ) : (
          <ol className="cl-rows">
            {waiting.map((c, i) => (
              <li key={c.id} className="cl-row">
                <span className="hn-n">{i + 1}</span>
                <SlotThumb name={c.slot} src={c.image} />
                <CallText call={c} />
                <span className="cl-actions">
                  <button type="button" className="adm-btn" disabled={action.busy} onClick={() => send(`${c.id}/play`)}>
                    Play
                  </button>
                  <button type="button" className="adm-btn" disabled={action.busy} onClick={() => send(`${c.id}/skip`)}>
                    Skip
                  </button>
                  <button type="button" className="adm-btn" disabled={action.busy} aria-label={`Delete ${c.name}'s call`} onClick={() => send(`${c.id}/delete`)}>
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
        <AddCall busy={action.busy} send={send} />
      </Card>

      {finished.length > 0 && (
        <Card
          title={`Played (${finished.length})`}
          aside={
            <span className="adm-card-tools">
              <button type="button" className="adm-btn" disabled={action.busy} onClick={() => send('clear')}>
                Clear played
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--danger"
                disabled={action.busy}
                onClick={() => window.confirm('Clear every call, the queue included? This cannot be undone.') && send('clear', { all: true })}
              >
                Clear everything
              </button>
            </span>
          }
        >
          <ol className="cl-rows">
            {finished.map((c) => (
              <li key={c.id} className="cl-row" data-quiet={c.status === 'skipped' || undefined}>
                <span className="hn-n" />
                <SlotThumb name={c.slot} src={c.image} />
                <CallText call={c} />
                <span className="cl-actions">
                  <span className="cl-result" data-none={c.win === null || undefined}>
                    {c.status === 'skipped' ? 'Skipped' : c.win === null ? 'Played' : `${money(c.win)}${c.bet ? `, ${formatMult(c.win / c.bet)}` : ''}`}
                  </span>
                  <button type="button" className="adm-btn" disabled={action.busy} onClick={() => send(`${c.id}/reopen`)}>
                    Back to queue
                  </button>
                  <button type="button" className="adm-btn" disabled={action.busy} aria-label={`Delete ${c.name}'s call`} onClick={() => send(`${c.id}/delete`)}>
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </>
  );
}

function CallText({ call }: { call: SlotCall }) {
  return (
    <span className="hn-main">
      <span className="hn-game">
        <b>{call.slot}</b>
        {!call.matched && <span className="tagchip">Not in Roobet&apos;s list</span>}
      </span>
      <i>
        {[call.name, call.provider, when(call.at)].filter(Boolean).join(', ')}
      </i>
    </span>
  );
}

type Send = (route: string, body?: unknown) => Promise<boolean>;

function NowPlaying({ call, bet, setBet, busy, send }: { call: SlotCall; bet: string; setBet: (v: string) => void; busy: boolean; send: Send }) {
  const [win, setWin] = useState('');
  const digits = (v: string) => v.replace(/[^\d.]/g, '');
  const multi = Number(bet) > 0 && win !== '' ? formatMult(Number(win) / Number(bet)) : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    await send(`${call.id}/result`, { bet, win });
  }

  return (
    <>
      <div className="cl-now">
        <SlotThumb name={call.slot} src={call.image} />
        <CallText call={call} />
      </div>
      <form className="adm-form adm-form--row" onSubmit={save}>
        <Field label="Bet, in dollars">
          <input inputMode="decimal" value={bet} onChange={(e) => setBet(digits(e.target.value))} placeholder="2" />
        </Field>
        <Field label={multi ? `What it paid (${multi})` : 'What it paid'}>
          <input inputMode="decimal" value={win} onChange={(e) => setWin(digits(e.target.value))} placeholder="0" autoFocus required />
        </Field>
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn adm-btn--go" disabled={busy}>
            Save the result
          </button>
          <button type="button" className="adm-btn" disabled={busy} onClick={() => send(`${call.id}/skip`)}>
            Skip it
          </button>
        </div>
      </form>
    </>
  );
}

function AddCall({ busy, send }: { busy: boolean; send: Send }) {
  const [name, setName] = useState('');
  const [slot, setSlot] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await send('add', { name, slot })) {
      setName('');
      setSlot('');
    }
  }

  return (
    <form className="adm-form adm-form--row" onSubmit={add}>
      <Field label="Add a call for">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Viewer's name" autoComplete="off" required />
      </Field>
      <div className="adm-field">
        <span>Slot</span>
        <SlotPicker value={slot} onChange={setSlot} placeholder="Search slots" ariaLabel="The slot to add" required />
      </div>
      <div className="adm-form-actions">
        <button type="submit" className="adm-btn" disabled={busy}>
          Add to the queue
        </button>
      </div>
    </form>
  );
}
