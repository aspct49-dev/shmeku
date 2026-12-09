import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { faceOf, type Faces } from '@/lib/faces';
import { formatCount } from '@/lib/format';
import { SITE } from '@/lib/site';
import type { EarnRule, Purse, ShopItem } from '@/lib/types';
import { Avatar } from '../Avatar';
import { Art, Spark } from '../art';
import { Command } from './OnStream';
import type { Pulse } from './pulse';

/** Coins round the chest: left, top and width in % of the stage, lean in degrees, drift in seconds. */
const COINS: { x: number; y: number; w: number; r: number; t: number }[] = [
  { x: 0, y: 50, w: 19, r: -16, t: 6.2 },
  { x: 82, y: 4, w: 15, r: 20, t: 5.4 },
  { x: 9, y: 6, w: 11, r: 34, t: 6.8 },
  { x: 86, y: 60, w: 12, r: -28, t: 5.9 },
];

/** Twinkles over the gold: left, top (% of the stage), size in px, delay in seconds. */
const SPARKS: [number, number, number, number][] = [
  [30, 4, 20, 0],
  [72, 30, 14, 1.2],
  [22, 36, 12, 2.1],
];

const berries = (n: number) => (n === 1 ? '1 Berry' : `${formatCount(n)} Berries`);

/**
 * Berries: what they are, every way there is to get them, who has earned the
 * most, and what they buy. The open chest is the one thing on the page that
 * moves: its coins drift and the gold twinkles.
 *
 * The stream's own rules (a message, an hour, a sub) lead, as they are set
 * right now; a hunt or a bingo is listed with a figure only when the figure
 * is on record.
 */
export function Berries({ earners, items, pulse, rules, faces }: { earners: Purse[]; items: ShopItem[]; pulse: Pulse; rules: EarnRule[]; faces: Faces }) {
  const hunt = pulse.hunt?.hunt ?? null;
  const bingo = pulse.bingo?.bingo ?? null;

  const ways: { title: string; text: ReactNode }[] = [
    ...rules.map((r) => ({ title: r.title, text: `${berries(r.amount)} ${r.per}: ${r.note}.` })),
    // With no rules running, Berries only come by hand.
    ...(rules.length === 0 ? [{ title: 'Handed Out on Stream', text: `${SITE.name} and the mods give Berries out while the stream is on.` }] : []),
    {
      title: 'Closest Guess on a Hunt',
      text:
        hunt && hunt.guessing && hunt.guessPrize > 0
          ? `Guess the final balance of a bonus hunt. The closest guess on the one running now wins ${berries(hunt.guessPrize)}.`
          : 'Guess the final balance of a bonus hunt. The closest guess wins the Berries on offer.',
    },
    {
      title: 'Bingo Squares and Lines',
      text:
        bingo && (bingo.squareBerries > 0 || bingo.lineBerries > 0)
          ? `On the board running now${bingo.squareBerries > 0 ? `, a paid square is worth ${berries(bingo.squareBerries)}` : ''}${
              bingo.lineBerries > 0 ? `${bingo.squareBerries > 0 ? ' and' : ','} the winning line pays ${berries(bingo.lineBerries)} each` : ''
            }.`
          : 'A bingo board can pay Berries for each paid square, and to everyone on the winning line.',
    },
  ];

  // What can be bought right now: a sold-out item is not on the shelf.
  const stocked = items.filter((i) => i.stock === null || i.stock > 0);
  const shelf = stocked.slice(0, 4);

  return (
    <section className="wrap hm-berries" aria-labelledby="hm-berries-title">
      <div className="hm-berries-grid">
        <div className="hm-berries-side">
          <h3>Ways to Earn Them</h3>
          <ul className="hm-ways">
            {ways.map((w) => (
              <li key={w.title}>
                <Art name="coin" className="hm-ways-coin" />
                <span>
                  <b>{w.title}</b>
                  {w.text}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="hm-berries-mid">
          <div className="loot" aria-hidden>
            <span className="loot-glow" />
            <Art name="chest-open" className="loot-chest" />
            {COINS.map((c, i) => (
              <span
                key={i}
                className="loot-coin"
                style={{ left: `${c.x}%`, top: `${c.y}%`, width: `${c.w}%`, '--r': `${c.r}deg`, '--t': `${c.t}s`, '--o': `${-i * 1.3}s` } as CSSProperties}
              >
                <Art name="coin" />
              </span>
            ))}
            {SPARKS.map(([left, top, size, delay], i) => (
              <Spark key={i} className="loot-spark" style={{ left: `${left}%`, top: `${top}%`, width: size, height: size, animationDelay: `${delay}s` }} />
            ))}
          </div>
          <h2 className="lettering hm-berries-title" id="hm-berries-title">
            Berries
          </h2>
          <p className="hm-berries-lede">
            The crew&apos;s pay. They are kept under your Kick name, so anything you earn in chat is waiting for you the first time you log in.
          </p>
          <div className="hm-berries-actions">
            <Link className="btn btn-primary" href="/shop">
              Open the shop
            </Link>
            <Command>!berries</Command>
          </div>
        </div>

        <div className="hm-berries-side">
          <h3>Top Earners</h3>
          {earners.length === 0 ? (
            <p className="hm-berries-none">Nobody has earned a Berry yet. The first name on this list could be yours.</p>
          ) : (
            <ol className="hm-earners">
              {earners.map((p) => (
                <li key={p.name}>
                  <Avatar name={p.name} src={faceOf(faces, p.name)} />
                  <b>{p.name}</b>
                  <span>{formatCount(p.earned)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {shelf.length > 0 && (
        <div className="hm-shelf">
          <h3>On the Shelf Now</h3>
          <ul>
            {shelf.map((item) => (
              <li key={item.id}>
                <Link href="/shop" className="hm-ticket">
                  <span className="hm-ticket-art" aria-hidden>
                    {item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- an admin's own picture, any host
                      <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      <Art name={item.art} />
                    )}
                  </span>
                  <span className="hm-ticket-name">{item.name}</span>
                  <span className="hm-ticket-price">
                    <Art name="coin" className="berry" />
                    {formatCount(item.cost)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {stocked.length > shelf.length && <p className="hm-shelf-more">And {formatCount(stocked.length - shelf.length)} more in the shop.</p>}
        </div>
      )}
    </section>
  );
}
