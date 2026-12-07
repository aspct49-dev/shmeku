'use client';

import { useState } from 'react';

import { api } from '@/components/client';
import type { Claim, ClaimStatus } from '@/lib/types';
import { count, Loading, Problem, useAction, useLoad, when } from './ui';

const TABS: (ClaimStatus | 'all')[] = ['pending', 'paid', 'rejected', 'all'];
const TAB_WORDS = { pending: 'Waiting', paid: 'Paid', rejected: 'Rejected', all: 'All' };

/** What people say they won and where to send it: mark a claim paid, or turn it down with a reason they see. */
export function Claims() {
  const [status, setStatus] = useState<ClaimStatus | 'all'>('pending');
  const { data, error, reload } = useLoad<{ claims: Claim[]; counts: Record<string, number> }>(`/api/admin/claims?status=${status}`);
  const action = useAction();

  const decide = (claim: Claim, paid: boolean) => {
    const reason = paid ? '' : window.prompt(`Why is ${claim.kick}'s claim turned down? They will see this.`);
    if (!paid && !reason) return;
    void action.run(() => api(`/api/admin/claims/${claim.id}`, paid ? { action: 'paid' } : { action: 'reject', reason })).then(reload);
  };

  return (
    <>
      <div className="adm-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === status} onClick={() => setStatus(t)}>
            {TAB_WORDS[t]}
            {t !== 'all' && data ? ` (${count(data.counts[t] ?? 0)})` : ''}
          </button>
        ))}
      </div>
      <Problem text={error || action.error} />
      {!data ? (
        <Loading />
      ) : data.claims.length === 0 ? (
        <p className="adm-quiet">Nothing here.</p>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Kick</th>
                <th>What they won</th>
                <th>Roobet</th>
                <th>Discord</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.claims.map((c) => (
                <tr key={c.id}>
                  <td>{when(c.at)}</td>
                  <td>
                    <b>{c.kick}</b>
                  </td>
                  <td>
                    {c.prize}
                    {c.reason ? ` / Turned down: ${c.reason}` : ''}
                  </td>
                  <td>{c.roobet}</td>
                  <td>{c.discord}</td>
                  <td className="adm-row-actions">
                    {c.status === 'pending' ? (
                      <>
                        <button type="button" className="adm-btn adm-btn--go" disabled={action.busy} onClick={() => decide(c, true)}>
                          Paid
                        </button>
                        <button type="button" className="adm-btn" disabled={action.busy} onClick={() => decide(c, false)}>
                          Reject
                        </button>
                      </>
                    ) : (
                      <span className="adm-quiet">
                        {TAB_WORDS[c.status]} by {c.decidedBy}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
