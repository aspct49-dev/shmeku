'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { api, errorText } from './client';

/** What you won, and where to send it. The claim then waits for an admin. */
export function ClaimForm({ roobet }: { roobet: string | null }) {
  const router = useRouter();
  const [prize, setPrize] = useState('');
  const [roobetName, setRoobetName] = useState(roobet ?? '');
  const [discord, setDiscord] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await api('/api/claims', { prize, roobet: roobetName, discord });
      setPrize('');
      setNote({ ok: true, text: 'Claim sent. It is listed below until it is paid.' });
      router.refresh();
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <label className="field">
        <span>What you won</span>
        <input value={prize} onChange={(e) => setPrize(e.target.value)} maxLength={200} placeholder="$50 from Friday's giveaway" autoComplete="off" required />
      </label>
      <label className="field">
        <span>Roobet username</span>
        <input value={roobetName} onChange={(e) => setRoobetName(e.target.value)} maxLength={30} autoComplete="off" spellCheck={false} required />
      </label>
      <label className="field">
        <span>Discord username</span>
        <input value={discord} onChange={(e) => setDiscord(e.target.value)} maxLength={40} autoComplete="off" spellCheck={false} required />
      </label>
      <button className="btn btn-small btn-primary" type="submit" disabled={busy}>
        {busy ? 'Sending' : 'Send claim'}
      </button>
      {note && (
        <p className={note.ok ? 'form-ok' : 'form-error'} role="status">
          {note.text}
        </p>
      )}
    </form>
  );
}
