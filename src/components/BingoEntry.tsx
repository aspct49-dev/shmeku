'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { api, errorText, loginUrl } from './client';
import { SlotPicker } from './SlotPicker';

/**
 * Enter the bingo from the site: the same pool `!bingo` in chat adds to.
 * Entering again changes the slot. Whoever holds a square is not asked: they
 * can enter again if it misses.
 */
export function BingoEntryForm({ bingoId, mine, holding, signedIn }: { bingoId: string; mine: string | null; holding: string | null; signedIn: boolean }) {
  const router = useRouter();
  const [slot, setSlot] = useState(mine ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!signedIn)
    return (
      <a className="btn btn-small btn-kick" href={loginUrl('/bingo')}>
        Log in to enter here
      </a>
    );

  if (holding)
    return (
      <p className="quiet">
        You hold a square with <b>{holding}</b>. If its bonus misses, you can enter again.
      </p>
    );

  async function send(action: 'enter' | 'leave') {
    setBusy(true);
    setError('');
    try {
      await api(`/api/bingo/${bingoId}/${action}`, action === 'enter' ? { slot } : {});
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
        <span>{mine ? `You are waiting with ${mine}. Change your slot:` : 'The Roobet slot you want played'}</span>
        <SlotPicker value={slot} onChange={setSlot} placeholder="Search Roobet's slots" ariaLabel="The slot you want played" required />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy}>
        {mine ? 'Change slot' : 'Enter the bingo'}
      </button>
      {mine && (
        <button className="text-button" type="button" onClick={() => send('leave')} disabled={busy}>
          Leave the pool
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
