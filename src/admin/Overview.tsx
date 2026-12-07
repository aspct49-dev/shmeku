'use client';

import type { SectionProps } from './AdminApp';
import { Card, count, Loading, Problem, useLoad } from './ui';

type Summary = {
  players: number;
  berries: number;
  pendingOrders: number;
  /** null for a mod: prize claims are the admins'. */
  pendingClaims: number | null;
  hunt: { name: string; status: string; guesses: number } | null;
  battle: { name: string; status: string; entrants: number; size: number } | null;
  kickReady: boolean;
  admins: string[];
};

/** What is waiting, and whether the site is set up. */
export function Overview({ open }: SectionProps) {
  const { data, error } = useLoad<Summary>('/api/admin/overview');
  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;

  return (
    <>
      <div className="adm-tiles">
        <button type="button" className="adm-tile" data-waiting={data.pendingOrders > 0 || undefined} onClick={() => open('orders')}>
          <b>{count(data.pendingOrders)}</b>
          <span>{data.pendingOrders === 1 ? 'order' : 'orders'} waiting</span>
        </button>
        {data.pendingClaims !== null && (
          <button type="button" className="adm-tile" data-waiting={data.pendingClaims > 0 || undefined} onClick={() => open('claims')}>
            <b>{count(data.pendingClaims)}</b>
            <span>prize {data.pendingClaims === 1 ? 'claim' : 'claims'} waiting</span>
          </button>
        )}
        <button type="button" className="adm-tile" onClick={() => open('hunts')}>
          <b>{data.hunt ? data.hunt.status : 'None'}</b>
          <span>{data.hunt ? `${data.hunt.name}, ${count(data.hunt.guesses)} ${data.hunt.guesses === 1 ? 'guess' : 'guesses'}` :'No hunt running'}</span>
        </button>
        <button type="button" className="adm-tile" onClick={() => open('battles')}>
          <b>{data.battle ? data.battle.status : 'None'}</b>
          <span>{data.battle ? `${data.battle.name}, ${data.battle.entrants} entered for ${data.battle.size} places` : 'No battle open'}</span>
        </button>
        <div className="adm-tile">
          <b>{count(data.players)}</b>
          <span>accounts, holding {count(data.berries)} Berries</span>
        </div>
      </div>

      <Card title="Set-Up">
        <ul className="adm-checks">
          <li data-ok={data.kickReady || undefined}>
            {data.kickReady
              ? 'Kick login is set up.'
              : 'Kick login is not set up: SESSION_SECRET, KICK_CLIENT_ID and KICK_CLIENT_SECRET are needed in .env.'}
          </li>
          <li data-ok={data.admins.length > 0 || undefined}>
            {data.admins.length > 0 ? `Admins: ${data.admins.join(', ')}.` : 'No admins: put Kick usernames in ADMIN_KICK_USERNAMES in .env.'}
          </li>
        </ul>
      </Card>
    </>
  );
}
