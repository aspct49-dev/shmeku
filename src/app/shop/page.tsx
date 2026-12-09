import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Avatar } from '@/components/Avatar';
import { Art } from '@/components/art';
import { KickIcon } from '@/components/icons';
import { CancelOrder, RedeemButton, type RedeemState } from '@/components/ShopActions';
import { formatCount } from '@/lib/format';
import { ROOBET, SITE, SOCIALS } from '@/lib/site';
import type { ShopItem, ShopOrder } from '@/lib/types';
import { findPlayer, getSession } from '@/server/auth';
import { balanceOf, topEarners } from '@/server/berries';
import { earnRules, earnSettings, type EarnSettings } from '@/server/earn';
import { facesFor } from '@/server/faces';
import { botStatus } from '@/server/kick/bot';
import { ordersOf, visibleItems } from '@/server/shop';

import '../features.css';
import '../shop.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Berry Shop',
  description: `Spend the Berries you earn on ${SITE.name}'s stream: ${ROOBET.name} tips, slot picks and more.`,
};

const STATUS_WORDS: Record<ShopOrder['status'], string> = {
  pending: 'Waiting for a mod',
  approved: 'Delivered',
  rejected: 'Turned down',
  cancelled: 'Cancelled',
};

const dayOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * One bill on the board: the pin, the torn sheet, the headline and the
 * picture. What goes under the picture is the caller's.
 */
function Bill({ as: Tag = 'li', state, notice, picture, stamp, children }: { as?: 'li' | 'div'; state?: RedeemState; notice?: boolean; picture: ReactNode; stamp?: string; children: ReactNode }) {
  return (
    <Tag className={notice ? 'bill bill--notice' : 'bill'} data-state={state}>
      <span className="bill-pin" aria-hidden />
      <div className="bill-sheet">
        <div className="bill-paper">
          <p className="bill-head" aria-hidden>
            {notice ? 'Notice' : 'Reward'}
          </p>
          <div className="bill-picture">
            <div className="bill-portrait">{picture}</div>
            {stamp && <span className="bill-stamp">{stamp}</span>}
          </div>
          {children}
        </div>
      </div>
    </Tag>
  );
}

/** How Berries are come by, said as it is: the stream's rules as they are set, or by hand while they are off. */
function HowToEarn({ earn, bot }: { earn: EarnSettings; bot: boolean }) {
  const rules = earnRules(earn);
  const chat = (
    <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
      {SITE.name}&apos;s Kick chat
    </a>
  );
  return (
    <div className="till-how" data-rules={rules.length > 0 || undefined}>
      <h2>How to Get Berries</h2>
      {rules.length > 0 ? (
        <>
          <ul className="till-rules">
            {rules.map((r) => (
              <li key={r.title}>
                <h3>{r.title}</h3>
                <p className="till-rate">
                  <Art name="coin" className="berry" />
                  <b>{formatCount(r.amount)}</b> {r.per}
                </p>
                <p className="till-note">{r.note}</p>
              </li>
            ))}
          </ul>
          <p className="till-more">
            Messages, hours and subs count in {chat}. Hunts, bingo and the mods pay more.{bot ? ' Type !berries in chat to hear your count.' : ''}
          </p>
        </>
      ) : (
        <p>
          {SITE.name} and the mods hand them out on stream, in {chat}, and the closest guess on a bonus hunt wins more.
          {bot ? ' Type !berries in chat to hear your count.' : ''}
        </p>
      )}
    </div>
  );
}

export default async function ShopPage() {
  const session = await getSession();
  const [items, top, berries, player, orders, earn, bot] = await Promise.all([
    visibleItems(),
    topEarners(10),
    session ? balanceOf(session.kick.username) : 0,
    session ? findPlayer(session.id) : null,
    session ? ordersOf(session.id) : [],
    earnSettings(),
    botStatus(),
  ]);
  const roobet = player?.roobet ?? null;
  const me = session?.kick.username.toLowerCase() ?? null;
  // Kick profile pictures for the top earners.
  const faces = await facesFor(top.map((p) => p.name));

  const stateOf = (item: ShopItem): RedeemState => {
    if (item.stock !== null && item.stock <= 0) return 'soldout';
    if (!session) return 'login';
    if (item.needsRoobet && !roobet) return 'roobet';
    return berries < item.cost ? 'short' : 'ok';
  };

  return (
    <div className="wrap page">
      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Berry Shop</h1>
          <p className="page-lede">
            Berries are the crew&apos;s pay. Every bill pinned to the board is a reward you can trade them for: redeem one and a mod delivers it.
          </p>
        </div>

        <aside className="till" aria-label="Your Berries">
          <div className="till-purse">
            <Art name="chest-open" className="till-chest" eager />
            {session ? (
              <p className="till-count">
                <b>
                  <Art name="coin" className="berry" eager />
                  {formatCount(berries)}
                </b>
                <span>Berries in your chest, {session.kick.username}</span>
              </p>
            ) : (
              <div className="till-count">
                <span>
                  Your Berries are kept under your Kick name{earn.enabled ? ', so what you earn in chat is waiting when you log in' : ''}.
                </span>
                <a className="btn btn-small btn-kick" href="/api/auth/kick/login?return=%2Fshop">
                  <KickIcon />
                  Log in with Kick
                </a>
              </div>
            )}
          </div>
          <HowToEarn earn={earn} bot={bot.connected} />
        </aside>
      </header>

      <section className="board" aria-label="Rewards">
        {items.length === 0 ? (
          <div className="bills">
            <Bill as="div" notice picture={<Art name="chest-shut" />}>
              <h2 className="bill-name">Nothing Is Pinned Up Yet</h2>
              <p className="bill-blurb">New rewards are on their way. Keep your Berries for now.</p>
            </Bill>
          </div>
        ) : (
          <ul className="bills">
            {items.map((item, i) => {
              const state = stateOf(item);
              const facts = [item.needsRoobet ? `Paid on ${ROOBET.name}` : '', item.stock !== null && item.stock > 0 ? `${formatCount(item.stock)} left` : ''].filter(Boolean).join(', ');
              return (
                <Bill
                  key={item.id}
                  state={state}
                  stamp={state === 'soldout' ? 'All gone' : undefined}
                  picture={
                    item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- an admin's own picture, any host
                      <img className="bill-photo" src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      <Art name={item.art} eager={i < 4} />
                    )
                  }
                >
                  <h2 className="bill-name">{item.name}</h2>
                  {item.blurb && <p className="bill-blurb">{item.blurb}</p>}
                  <div className="bill-foot">
                    <p className="bill-price">
                      <Art name="coin" className="berry" />
                      <b>{formatCount(item.cost)}</b>
                      Berries
                    </p>
                    <RedeemButton
                      item={{ id: item.id, name: item.name, cost: item.cost, needsRoobet: item.needsRoobet }}
                      state={state}
                      short={item.cost - berries}
                      roobet={roobet}
                    />
                    <p className="bill-small">
                      <span>No. {String(i + 1).padStart(3, '0')}</span>
                      {facts && <span>{facts}</span>}
                    </p>
                  </div>
                </Bill>
              );
            })}
          </ul>
        )}
      </section>

      <div className="split shop-lists">
        <section aria-labelledby="orders-title">
          <h2 className="split-title" id="orders-title">
            Your Orders
          </h2>
          <p className="split-note">What you have redeemed, and where it has got to.</p>
          {!session ? (
            <div className="page-sheet">
              <p className="page-sheet-empty">Log in with Kick and your orders are listed here.</p>
            </div>
          ) : orders.length === 0 ? (
            <div className="page-sheet">
              <p className="page-sheet-empty">Nothing yet. Redeem a reward and it is written down here until a mod delivers it.</p>
            </div>
          ) : (
            <ul className="page-sheet">
              {orders.map((o) => (
                <li key={o.id} data-status={o.status}>
                  <div className="row-main">
                    <b>{o.itemName}</b>
                    <p className="row-meta">
                      <span className="order-status" data-status={o.status}>
                        {STATUS_WORDS[o.status]}
                      </span>
                      <span>{dayOf(o.at)}</span>
                      {o.status === 'rejected' && o.reason ? <span>Reason: {o.reason}</span> : null}
                    </p>
                  </div>
                  <div className="row-side">
                    <span className="row-berries">
                      <Art name="coin" className="berry" />
                      {formatCount(o.cost)}
                    </span>
                    {o.status === 'pending' && <CancelOrder id={o.id} />}
                    {(o.status === 'rejected' || o.status === 'cancelled') && <span>returned to you</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="earners-title">
          <h2 className="split-title" id="earners-title">
            Top Earners
          </h2>
          <p className="split-note">Berries earned, all time. Spending them does not move you down.</p>
          {top.length === 0 ? (
            <div className="page-sheet">
              <p className="page-sheet-empty">Nobody has earned a Berry yet. The first name here could be yours.</p>
            </div>
          ) : (
            <ol className="page-sheet page-sheet--ranked">
              {top.map((p) => {
                const mine = p.name.toLowerCase() === me;
                return (
                  <li key={p.name} data-mine={mine || undefined}>
                    <div className="row-main">
                      <Avatar name={p.name} src={faces[p.name.toLowerCase()]} />
                      <b>{p.name}</b>
                      {mine && <span className="row-you">you</span>}
                    </div>
                    <span className="row-berries">
                      <Art name="coin" className="berry" />
                      {formatCount(p.earned)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
