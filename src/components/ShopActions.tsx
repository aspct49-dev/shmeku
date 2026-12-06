'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { formatCount } from '@/lib/format';
import { api, errorText, loginUrl, refreshMe } from './client';

/** Why a visitor can or cannot redeem an item right now. */
export type RedeemState = 'ok' | 'login' | 'roobet' | 'short' | 'soldout';

type Props = {
  item: { id: string; name: string; cost: number; needsRoobet: boolean };
  state: RedeemState;
  /** Berries still needed, when `state` is 'short'. */
  short?: number;
  roobet?: string | null;
};

/** The button at the foot of a bill on the shop's board, and the confirmation it opens. */
export function RedeemButton({ item, state, short = 0, roobet }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (state === 'login')
    return (
      <a className="btn btn-small btn-kick" href={loginUrl('/shop')}>
        Log in to redeem
      </a>
    );
  if (state === 'soldout')
    return (
      <button className="btn btn-small btn-dark" type="button" disabled>
        Sold out
      </button>
    );
  if (state === 'roobet')
    return (
      <Link className="btn btn-small btn-dark" href="/account">
        Add Roobet name
      </Link>
    );
  if (state === 'short')
    return (
      <button className="btn btn-small btn-dark" type="button" disabled>
        {formatCount(short)} short
      </button>
    );

  async function redeem() {
    setBusy(true);
    setError('');
    try {
      await api('/api/shop/redeem', { itemId: item.id, note });
      dialog.current?.close();
      setNote('');
      void refreshMe();
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn btn-small btn-primary" type="button" onClick={() => dialog.current?.showModal()}>
        Redeem
      </button>

      <dialog ref={dialog} className="sheet-dialog" aria-labelledby={`redeem-${item.id}`} onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="sheet-dialog-body">
          <h2 id={`redeem-${item.id}`}>Redeem {item.name}?</h2>
          <p>
            This takes <b>{formatCount(item.cost)} Berries</b> now. A mod then delivers it
            {item.needsRoobet && roobet ? (
              <>
                {' '}
                to your Roobet account, <b>{roobet}</b>
              </>
            ) : null}
            . If it is turned down, or you cancel while it is waiting, the Berries come back.
          </p>
          <label className="field">
            <span>Anything the mods should know (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="The slot you want, for example" />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="sheet-dialog-actions">
            <button className="btn btn-small btn-primary" type="button" onClick={redeem} disabled={busy}>
              {busy ? 'Redeeming' : 'Redeem'}
            </button>
            <button className="btn btn-small btn-dark" type="button" onClick={() => dialog.current?.close()}>
              Keep my Berries
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

/** Cancel an order that is still waiting; the Berries come back. */
export function CancelOrder({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await api(`/api/shop/orders/${id}/cancel`, {});
      void refreshMe();
      router.refresh();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <>
      <button className="text-button" type="button" onClick={cancel} disabled={busy}>
        {busy ? 'Cancelling' : 'Cancel order'}
      </button>
      {error && (
        <span className="form-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
