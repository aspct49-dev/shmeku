'use client';

import { useEffect, useState, type ComponentType } from 'react';

import { loginUrl, useMe } from '@/components/client';
import { KickIcon } from '@/components/icons';
import { Battles } from './Battles';
import { Bingo } from './Bingo';
import { Bot } from './Bot';
import { Calls } from './Calls';
import { Claims } from './Claims';
import { Hunts } from './Hunts';
import { Overlays } from './Overlays';
import { Overview } from './Overview';
import { Berries, Team } from './People';
import { Providers } from './Providers';
import { Items, Orders } from './Shop';

export type SectionProps = { open: (id: string) => void };

/** `mod: true` sections are the ones a mod sees; keep in step with MOD_ROUTES in src/server/api.ts. */
const SECTIONS: { id: string; label: string; group: string; mod?: boolean; Page: ComponentType<SectionProps> }[] = [
  { id: 'overview', label: 'Overview', group: 'Site', mod: true, Page: Overview },
  { id: 'orders', label: 'Shop Orders', group: 'Site', mod: true, Page: Orders },
  { id: 'claims', label: 'Prize Claims', group: 'Site', Page: Claims },
  { id: 'items', label: 'Shop Items', group: 'Site', Page: Items },
  { id: 'berries', label: 'Berries and Players', group: 'Site', Page: Berries },
  { id: 'team', label: 'Mods and Activity', group: 'Site', Page: Team },
  { id: 'hunts', label: 'Bonus Hunts', group: 'Stream', mod: true, Page: Hunts },
  { id: 'battles', label: 'Battles', group: 'Stream', mod: true, Page: Battles },
  { id: 'bingo', label: 'Slot Bingo', group: 'Stream', mod: true, Page: Bingo },
  { id: 'provider', label: 'Provider Battles', group: 'Stream', mod: true, Page: Providers },
  { id: 'calls', label: 'Slot Calls', group: 'Stream', mod: true, Page: Calls },
  { id: 'overlays', label: 'Overlays', group: 'Stream', mod: true, Page: Overlays },
  { id: 'bot', label: 'Chat Bot', group: 'Stream', Page: Bot },
];

export function AdminApp() {
  const me = useMe();

  if (!me)
    return (
      <div className="adm-gate">
        <p className="adm-quiet">Loading.</p>
      </div>
    );

  if (!me.user || !(me.admin || me.mod)) {
    return (
      <div className="adm-gate">
        <div className="adm-card adm-gate-card">
          <h1>Admin</h1>
          {!me.user ? (
            me.kickReady ? (
              <>
                <p>Log in with the Kick account that is on the admin list.</p>
                <a className="btn btn-small btn-kick" href={loginUrl('/admin')}>
                  <KickIcon />
                  Log in with Kick
                </a>
              </>
            ) : (
              <p>
                Kick login is not set up yet. Put <code>SESSION_SECRET</code>, <code>KICK_CLIENT_ID</code> and{' '}
                <code>KICK_CLIENT_SECRET</code> in the server&apos;s <code>.env</code> and restart it (see{' '}
                <code>.env.example</code>).
              </p>
            )
          ) : (
            <p>
              <b>{me.user.kick.username}</b> is not an admin or a mod. An admin is added by putting the Kick username in{' '}
              <code>ADMIN_KICK_USERNAMES</code> in the server&apos;s <code>.env</code> and restarting it. A mod is added by
              an admin, under Mods and Activity.
            </p>
          )}
        </div>
      </div>
    );
  }

  return <Shell mod={!me.admin} />;
}

function Shell({ mod }: { mod: boolean }) {
  const sections = mod ? SECTIONS.filter((s) => s.mod) : SECTIONS;
  const [tab, setTab] = useState('overview');

  // The open section lives in the address, so a reload or a shared link lands on it.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted) setTab(wanted);
  }, []);

  const open = (id: string) => {
    window.history.replaceState(null, '', `/admin?tab=${id}`);
    setTab(id);
  };

  const current = sections.find((s) => s.id === tab) ?? sections[0];
  const groups = [...new Set(sections.map((s) => s.group))];

  return (
    <div className="adm">
      <nav className="adm-nav" aria-label="Admin sections">
        {groups.map((group) => (
          <div className="adm-nav-group" key={group}>
            <span>{group}</span>
            {sections
              .filter((s) => s.group === group)
              .map((s) => (
                <button key={s.id} type="button" aria-current={s.id === current.id ? 'page' : undefined} onClick={() => open(s.id)}>
                  {s.label}
                </button>
              ))}
          </div>
        ))}
      </nav>

      <section className="adm-main" aria-labelledby="adm-title">
        <h1 id="adm-title">{current.label}</h1>
        <current.Page key={current.id} open={open} />
      </section>
    </div>
  );
}
