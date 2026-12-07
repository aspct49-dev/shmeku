import type { Metadata } from 'next';

import { ClaimForm } from '@/components/ClaimForm';
import { KickIcon } from '@/components/icons';
import { ROOBET, SITE } from '@/lib/site';
import type { ClaimStatus } from '@/lib/types';
import { findPlayer, getSession, kickReady } from '@/server/auth';
import { claimsOf } from '@/server/claims';

import '../features.css';
import '../shop.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Claim a Prize' };

const STATUS_WORDS: Record<ClaimStatus, string> = { pending: 'Waiting', paid: 'Paid', rejected: 'Turned down' };
/** The stamp's colours are the shop's: its "approved" is this page's "paid". */
const STAMP: Record<ClaimStatus, string> = { pending: 'pending', paid: 'approved', rejected: 'rejected' };

const dayOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export default async function ClaimPage() {
  const session = await getSession();
  const [player, claims] = session ? await Promise.all([findPlayer(session.id), claimsOf(session.id)]) : [null, []];

  return (
    <div className="wrap page page--narrow">
      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Claim a Prize</h1>
          <p className="page-lede">
            Won a giveaway, a leaderboard place or a prize on stream? Say what it was and where to send it, and {SITE.name} pays it out.
          </p>
        </div>
      </header>

      <div className="sheet-stack">
        <section className="sheet">
          {session ? (
            <>
              <ClaimForm roobet={player?.roobet ?? null} />
              <p className="quiet-on-paper">
                Sent as {session.kick.username}. Only {SITE.name} sees your {ROOBET.name} and Discord names.
              </p>
            </>
          ) : kickReady() ? (
            <>
              <p className="quiet-on-paper">Log in first, so {SITE.name} knows which viewer is claiming.</p>
              <a className="btn btn-kick" href="/api/auth/kick/login?return=%2Fclaim">
                <KickIcon />
                Log in with Kick
              </a>
            </>
          ) : (
            <p className="quiet-on-paper">Kick login is not set up on this site yet. Check back soon.</p>
          )}
        </section>

        {claims.length > 0 && (
          <section aria-labelledby="claims-title">
            <h2 className="split-title" id="claims-title">
              Your Claims
            </h2>
            <ul className="page-sheet claim-list">
              {claims.map((c) => (
                <li key={c.id}>
                  <div className="row-main">
                    <b>{c.prize}</b>
                    <p className="row-meta">
                      <span className="order-status" data-status={STAMP[c.status]}>
                        {STATUS_WORDS[c.status]}
                      </span>
                      <span>{dayOf(c.at)}</span>
                      <span>
                        {ROOBET.name}: {c.roobet}
                      </span>
                      <span>Discord: {c.discord}</span>
                      {c.status === 'rejected' && c.reason ? <span>Reason: {c.reason}</span> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
