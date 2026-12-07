import type { Metadata } from 'next';
import Link from 'next/link';

import { Avatar } from '@/components/AccountButton';
import { Art } from '@/components/art';
import { KickIcon } from '@/components/icons';
import { LogoutButton, RoobetForm } from '@/components/StreamActions';
import { formatCount } from '@/lib/format';
import { ROOBET, SITE } from '@/lib/site';
import { findPlayer, getSession, isAdmin, isMod, kickReady } from '@/server/auth';
import { purseOf } from '@/server/berries';

import '../features.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Your Account', robots: { index: false } };

export default async function AccountPage() {
  const session = await getSession();

  if (!session) {
    return (
      <div className="wrap page page--narrow">
        <header className="page-head">
          <div>
            <h1 className="lettering page-title">Your Account</h1>
            <p className="page-lede">
              Log in with the Kick account you watch {SITE.name} with. Your Berries are kept under that name, so anything
              you were given on stream is already waiting.
            </p>
          </div>
        </header>
        <div className="sheet">
          {kickReady() ? (
            <a className="btn btn-kick" href="/api/auth/kick/login?return=%2Faccount">
              <KickIcon />
              Log in with Kick
            </a>
          ) : (
            <p className="quiet-on-paper">Kick login is not set up on this site yet. Check back soon.</p>
          )}
        </div>
      </div>
    );
  }

  const [player, purse, mod] = await Promise.all([findPlayer(session.id), purseOf(session.kick.username), isMod(session)]);
  const staff = isAdmin(session) || mod;

  return (
    <div className="wrap page page--narrow">
      <header className="page-head">
        <div className="account-who">
          <Avatar name={session.kick.username} src={session.kick.avatar} className="avatar--big" />
          <div>
            <h1 className="lettering page-title">{session.kick.username}</h1>
            <p className="page-lede">Signed in with Kick.</p>
          </div>
        </div>
      </header>

      <div className="sheet-stack">
        <section className="sheet" aria-labelledby="berries-title">
          <h2 id="berries-title">Berries</h2>
          <p className="berry-count">
            <Art name="coin" className="berry" />
            <b>{formatCount(purse.balance)}</b>
            <span>to spend, {formatCount(purse.earned)} earned all time</span>
          </p>
          <Link className="btn btn-small btn-primary" href="/shop">
            Open the shop
          </Link>
        </section>

        <section className="sheet" aria-labelledby="roobet-title">
          <h2 id="roobet-title">Your {ROOBET.name} Name</h2>
          <p className="quiet-on-paper">
            Tips and prizes are sent to this {ROOBET.name} account, and what it wagers under code {ROOBET.code} earns Berries from the
            moment you add it, so type it exactly as it is on {ROOBET.name}. It is shown to {SITE.name} and the mods only.
          </p>
          <RoobetForm current={player?.roobet ?? null} />
        </section>

        <section className="sheet sheet--row">
          {staff && (
            <Link className="btn btn-small btn-dark" href="/admin">
              Admin panel
            </Link>
          )}
          <LogoutButton />
        </section>
      </div>
    </div>
  );
}
