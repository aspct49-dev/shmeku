'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { api, errorText, loginUrl } from './client';
import { SlotPicker } from './SlotPicker';

/**
 * Enter the provider battle from the site: the same pool `!crew` in chat adds
 * to. The slot has to come from Roobet's list, because its provider is the
 * crew. Entering again changes the slot. Whoever has been drawn onto a crew is
 * not asked.
 */
export function ProviderEntryForm({ battleId, mine, crew, signedIn }: { battleId: string; mine: { slot: string; provider: string } | null; crew: { slot: string; provider: string } | null; signedIn: boolean }) {
  const router = useRouter();
  const [slot, setSlot] = useState(mine?.slot ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!signedIn)
    return (
      <a className="btn btn-small btn-kick" href={loginUrl('/provider-battles')}>
        Log in to enter here
      </a>
    );

  if (crew)
    return (
      <p className="quiet">
        You are on the <b>{crew.provider}</b> crew with <b>{crew.slot}</b>. Good luck out there.
      </p>
    );

  async function send(action: 'enter' | 'leave') {
    setBusy(true);
    setError('');
    try {
      await api(`/api/provider/${battleId}/${action}`, action === 'enter' ? { slot } : {});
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
        <span>{mine ? `You are waiting with ${mine.slot}, for the ${mine.provider} crew. Change your slot:` : 'The Roobet slot you want played'}</span>
        <SlotPicker value={slot} onChange={setSlot} placeholder="Search Roobet's slots" ariaLabel="The slot you want played" required />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy}>
        {mine ? 'Change slot' : 'Enter the battle'}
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
