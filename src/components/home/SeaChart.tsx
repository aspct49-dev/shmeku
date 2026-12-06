import Link from 'next/link';
import type { ReactNode } from 'react';

import { formatCount } from '@/lib/format';
import type { ShopItem } from '@/lib/types';
import { Art } from '../art';
import { Command } from './OnStream';
import type { Pulse } from './pulse';

/**
 * What there is to do, drawn as the chart it would be in this world: five
 * islands on a sheet of parchment with a course marked between them. Each
 * island carries the thing itself (a chest to open, a flag to fight under, a
 * board, the captain's hat, a pile of coin), one line about it, what is
 * happening there right now, and what to type in chat to take part.
 *
 * The course is decoration: the islands are in no order and carry no numbers.
 */

type Tone = 'live' | 'open' | 'off';

const count = (n: number, one: string, many: string, none: string) => (n === 0 ? none : `${formatCount(n)} ${n === 1 ? one : many}`);

function statusOf(pulse: Pulse, items: ShopItem[]) {
  const hunt = pulse.hunt;
  const battle = pulse.battle;
  const bingo = pulse.bingo;
  const { calls } = pulse;

  return {
    hunts: hunt
      ? hunt.hunt.status === 'opening'
        ? { tone: 'live' as Tone, text: `${hunt.stats.opened} of ${hunt.stats.count} opened` }
        : { tone: 'open' as Tone, text: hunt.hunt.guessing ? 'Guessing is open' : 'Collecting bonuses' }
      : { tone: 'off' as Tone, text: count(pulse.huntsFinished, 'hunt finished', 'hunts finished', 'None run yet') },
    battles: battle
      ? battle.battle.status === 'open'
        ? { tone: 'open' as Tone, text: `Entries open, ${formatCount(battle.battle.entrants.length)} in` }
        : { tone: 'live' as Tone, text: battle.round ? `Live: ${battle.round.toLowerCase()}` : 'Bracket is up' }
      : { tone: 'off' as Tone, text: count(pulse.battlesPlayed, 'battle played', 'battles played', 'None played yet') },
    bingo: bingo
      ? bingo.bingo.status === 'open'
        ? { tone: 'open' as Tone, text: `Entries open, ${formatCount(bingo.bingo.pool.length)} in` }
        : { tone: 'live' as Tone, text: `${bingo.paid} of ${bingo.bingo.squares.length} paid` }
      : { tone: 'off' as Tone, text: count(pulse.bingosPlayed, 'board played', 'boards played', 'None played yet') },
    calls: calls.playing
      ? { tone: 'live' as Tone, text: `Playing now, ${formatCount(calls.waiting)} waiting` }
      : calls.open
        ? { tone: 'open' as Tone, text: `Open, ${formatCount(calls.waiting)} waiting` }
        : { tone: 'off' as Tone, text: count(calls.played, 'call played', 'calls played', 'None played yet') },
    shop: { tone: 'off' as Tone, text: count(items.length, 'item on the shelf', 'items on the shelf', 'Shelves are empty') },
  };
}

function Port({
  id,
  href,
  name,
  line,
  status,
  isle,
  extra,
}: {
  id: string;
  href: string;
  name: string;
  line: string;
  status: { tone: Tone; text: string };
  isle: ReactNode;
  extra: ReactNode;
}) {
  return (
    <li className="hm-port" data-port={id}>
      <Link className="hm-port-link" href={href}>
        <span className="hm-isle" aria-hidden>
          <span className="hm-isle-land" />
          {isle}
        </span>
        <h3>{name}</h3>
        <p>{line}</p>
        <span className="hm-port-status" data-tone={status.tone}>
          {status.text}
        </span>
        {extra}
      </Link>
    </li>
  );
}

export function SeaChart({ pulse, items: all }: { pulse: Pulse; items: ShopItem[] }) {
  // What can be bought right now: a sold-out item is not on the shelf.
  const items = all.filter((i) => i.stock === null || i.stock > 0);
  const status = statusOf(pulse, items);
  const cheapest = items.reduce<number | null>((min, i) => (min === null || i.cost < min ? i.cost : min), null);

  return (
    <section className="wrap hm-chart-wrap" aria-labelledby="hm-chart-title">
      <div className="hm-chart">
        {/* The compass rose, top left, and a few waves: what any chart has in its empty water. */}
        <svg className="hm-chart-rose" viewBox="0 0 100 100" aria-hidden focusable="false">
          <circle cx="50" cy="50" r="33" />
          <circle cx="50" cy="50" r="26" />
          <path className="hm-rose-minor" d="M50 50 68 32 55 50 68 68 50 55 32 68 45 50 32 32Z" />
          <path className="hm-rose-major" d="M50 4 57 43 96 50 57 57 50 96 43 57 4 50 43 43Z" />
          <path className="hm-rose-shade" d="M50 4 50 50 43 43ZM96 50 50 50 57 43ZM50 96 50 50 57 57ZM4 50 50 50 43 57Z" />
        </svg>
        <svg className="hm-chart-waves" viewBox="0 0 300 60" aria-hidden focusable="false">
          <path d="M4 14q8-9 16 0t16 0M70 40q8-9 16 0t16 0t16 0M168 12q8-9 16 0t16 0M236 44q8-9 16 0t16 0M262 20q7-8 14 0" />
        </svg>

        <header className="hm-chart-head">
          <h2 id="hm-chart-title">Ports of Call</h2>
          <p>Five things to do with the crew. Four are played live on stream and joined from chat; the fifth is where the Berries go.</p>
        </header>

        <div className="hm-ports-box">
          <svg className="hm-course" viewBox="0 0 1000 188" preserveAspectRatio="none" aria-hidden focusable="false">
            <path d="M-10 160C40 160 50 100 100 100S220 156 300 156 420 100 500 100 620 156 700 156 820 100 900 100" />
          </svg>

          <ul className="hm-ports">
            <Port
              id="hunts"
              href="/bonus-hunts"
              name="Bonus Hunts"
              line="Every bonus opened live, with the running total. Guess the final balance and the closest guess wins."
              status={status.hunts}
              isle={<Art name="chest-shut" className="hm-isle-art" />}
              extra={<Command>!guess 1250</Command>}
            />
            <Port
              id="battles"
              href="/battles"
              name="Slot Battles"
              line="Knockout brackets drawn from chat. One bonus each, and the higher multiplier goes through."
              status={status.battles}
              isle={<Art name="emblem" className="hm-isle-art" />}
              extra={<Command>!join sweet bonanza</Command>}
            />
            <Port
              id="bingo"
              href="/bingo"
              name="Slot Bingo"
              line="Nine slots on a board. A bonus that hits the target pays its square, and three in a line is bingo."
              status={status.bingo}
              isle={
                <span className="hm-isle-board">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <i key={i}>{i % 4 === 0 && <Art name="coin" />}</i>
                  ))}
                </span>
              }
              extra={<Command>!bingo sweet bonanza</Command>}
            />
            <Port
              id="calls"
              href="/calls"
              name="Slot Calls"
              line="Name the slot that gets played next. Calls are played in the order they came in."
              status={status.calls}
              isle={<Art name="hat" className="hm-isle-art" />}
              extra={<Command>!call sweet bonanza</Command>}
            />
            <Port
              id="shop"
              href="/shop"
              name="Berry Shop"
              line={
                items.length > 0
                  ? `Where Berries are spent. On the shelf now: ${items
                      .slice(0, 2)
                      .map((i) => i.name)
                      .join(', ')}${items.length > 2 ? ' and more' : ''}.`
                  : 'Where Berries are spent. The shelves are being restocked.'
              }
              status={status.shop}
              isle={
                <>
                  <span className="hm-isle-x" />
                  <span className="hm-isle-coins">
                    <Art name="coin" />
                    <Art name="coin" />
                    <Art name="coin" />
                  </span>
                </>
              }
              extra={
                <span className="hm-port-pay">
                  <Art name="coin" className="berry" />
                  {cheapest !== null ? `From ${formatCount(cheapest)} Berries` : 'Paid in Berries'}
                </span>
              }
            />
          </ul>
        </div>
      </div>
    </section>
  );
}
