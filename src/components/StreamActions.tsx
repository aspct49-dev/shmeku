'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

import { formatMoney } from '@/lib/format';
import { api, errorText, loginUrl } from './client';
import { SlotPicker } from './SlotPicker';

/**
 * Re-reads the page from the server every so often while something on it is
 * live (a hunt being opened, a bracket being played), and only while the tab
 * is the one being looked at.
 */
export function LiveRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

/** Guess a hunt's final balance. Guessing again replaces the guess. */
export function HuntGuess({ huntId, mine, signedIn }: { huntId: string; mine: number | null; signedIn: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(mine === null ? '' : String(mine));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!signedIn)
    return (
      <a className="btn btn-small btn-kick" href={loginUrl('/bonus-hunts')}>
        Log in to guess
      </a>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/api/hunts/${huntId}/guess`, { amount: value });
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <label className="field">
        <span>{mine === null ? 'Your guess, in dollars' : `Your guess is ${formatMoney(mine, { cents: true })}. Change it:`}</span>
        <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))} placeholder="1250" required />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving' : mine === null ? 'Lock it in' : 'Change guess'}
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Enter an open battle with the slot you want played, change it, or drop out. */
export function BattleEntry({ battleId, mine, signedIn }: { battleId: string; mine: string | null; signedIn: boolean }) {
  const router = useRouter();
  const [slot, setSlot] = useState(mine ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!signedIn)
    return (
      <a className="btn btn-small btn-kick" href={loginUrl('/battles')}>
        Log in to enter
      </a>
    );

  async function send(action: 'enter' | 'leave') {
    setBusy(true);
    setError('');
    try {
      await api(`/api/battles/${battleId}/${action}`, action === 'enter' ? { slot } : {});
      if (action === 'leave') setSlot('');
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send('enter');
      }}
    >
      <label className="field field--slot">
        <span>{mine ? `You are in with ${mine}. Change your slot:` : 'The Roobet slot you want played'}</span>
        <SlotPicker value={slot} onChange={setSlot} placeholder="Search Roobet's slots" ariaLabel="The slot you want played" required />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy}>
        {mine ? 'Change slot' : 'Enter the battle'}
      </button>
      {mine && (
        <button className="text-button" type="button" onClick={() => send('leave')} disabled={busy}>
          Drop out
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Call a slot from the site: the same queue `!call` in chat adds to. */
export function CallForm({ mine, signedIn }: { mine: string | null; signedIn: boolean }) {
  const router = useRouter();
  const [slot, setSlot] = useState(mine ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!signedIn)
    return (
      <a className="btn btn-small btn-kick" href={loginUrl('/calls')}>
        Log in to call a slot here
      </a>
    );

  async function send(cancel: boolean) {
    setBusy(true);
    setError('');
    try {
      await api(cancel ? '/api/calls/cancel' : '/api/calls', cancel ? {} : { slot });
      if (cancel) setSlot('');
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      <label className="field field--slot">
        <span>{mine ? `Your call is ${mine}. Change it:` : 'The Roobet slot you want played'}</span>
        <SlotPicker value={slot} onChange={setSlot} placeholder="Search Roobet's slots" ariaLabel="The slot you want played" required />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy}>
        {mine ? 'Change my call' : 'Call it'}
      </button>
      {mine && (
        <button className="text-button" type="button" onClick={() => send(true)} disabled={busy}>
          Take it back
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** The Roobet username prizes are sent to. */
export function RoobetForm({ current }: { current: string | null }) {
  const router = useRouter();
  const [name, setName] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await api('/api/account/roobet', { name });
      setNote({ ok: true, text: name ? 'Saved.' : 'Removed.' });
      router.refresh();
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <label className="field">
        <span>Roobet username</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="off" spellCheck={false} />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy || name === (current ?? '')}>
        Save
      </button>
      {note && (
        <p className={note.ok ? 'form-ok' : 'form-error'} role="status">
          {note.text}
        </p>
      )}
    </form>
  );
}

export function LogoutButton() {
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    await api('/api/auth/logout', {}).catch(() => {});
    // A full load, so every part of the page forgets who was signed in.
    window.location.assign('/');
  }
  return (
    <button className="btn btn-small btn-dark" type="button" onClick={logout} disabled={busy}>
      Log out
    </button>
  );
}
