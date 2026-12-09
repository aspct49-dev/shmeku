import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { Avatar, Who } from '@/components/Avatar';
import { Art } from '@/components/art';
import { SlotThumb } from '@/components/SlotPicker';
import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatCount, formatMoney } from '@/lib/format';
import { hallOfFame, type Hit } from '@/lib/records';
import { SITE, SOCIALS } from '@/lib/site';
import type { SlotCalls } from '@/lib/types';
import { publicBattles } from '@/server/battles';
import { allBingos } from '@/server/bingo';
import { allCalls } from '@/server/calls';
import { facesFor, peopleIn } from '@/server/faces';
import { allHunts } from '@/server/hunts';

import '../features.css';
import '../stream.css';
import '../records.css';

// The records are worked out from the tables on every visit: they move the
// moment a bigger one is entered.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Hall of Fame',
  description: `The records set on ${SITE.name}'s stream: the biggest multipliers, the best bonus hunts, the battle champions, the sharpest guessers and the slots chat picks most.`,
  alternates: { canonical: '/hall-of-fame' },
};

const NO_CALLS: SlotCalls = { open: false, announce: true, calls: [] };

/** One table that cannot be read leaves its boards empty; it does not take the page down. */
const safe = <T,>(what: string, reading: Promise<T>, fallback: T): Promise<T> =>
  reading.catch((err) => {
    console.error(`[hall of fame] could not read ${what}:`, err instanceof Error ? err.message : err);
    return fallback;
  });

const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });
const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;
const day = (at: number) => (at > 0 ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

const SOURCE: Record<Hit['source'], string> = { hunt: 'Bonus Hunt', battle: 'Slot Battle', call: 'Slot Call', bingo: 'Slot Bingo' };

/** Who and where, in one line: "ViewerTwo, Viewer cup, final". */
const whoWhere = (h: Hit) => [h.player, h.where].filter(Boolean).join(', ');

/** The same line on the page, with the viewer's Kick picture in front of their name. */
function WhoWhere({ hit: h, faces }: { hit: Hit; faces: Faces }) {
  return (
    <>
      {h.player && <Who name={h.player} src={faceOf(faces, h.player)} />}
      {h.player && h.where ? ', ' : ''}
      {h.where}
    </>
  );
}

/* ------------------------------------------------------------------ pieces */

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** A titled part of the page. Each one draws its records its own way. */
function Section({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) {
  return (
    <section className="hof-section" data-part={id} aria-labelledby={`hof-${id}`}>
      <header className="hof-head">
        <h2 className="lettering" id={`hof-${id}`}>
          {title}
        </h2>
        <p>{note}</p>
      </header>
      {children}
    </section>
  );
}

/** Nothing on record for a part yet: a shut chest, and where the first one will come from. */
function Empty({ text, href, link }: { text: string; href: string; link: string }) {
  return (
    <div className="hof-none">
      <Art name="chest-shut" className="hof-none-chest" />
      <p>
        {text} <Link href={href}>{link}</Link>
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------- page */

export default async function HallOfFamePage() {
  const [hunts, battles, bingos, calls] = await Promise.all([
    safe('the hunts', allHunts(), []),
    safe('the battles', publicBattles(), []),
    safe('the bingos', allBingos(), []),
    safe('the slot calls', allCalls(), NO_CALLS),
  ]);
  const hall = hallOfFame({ hunts, battles, bingos, calls: calls.calls });
  const { totals } = hall;
  const kick = SOCIALS.kick ? SOCIALS.kick.replace('https://', '') : '';

  const crown = hall.hits[0] ?? null;
  const shelf = hall.hits.slice(1, 4);
  const trail = hall.hits.slice(4, 10);

  const payouts = hall.payouts.slice(0, 6);
  const topPayout = payouts[0]?.payout ?? 0;

  const podium = hall.fighters.slice(0, 3);
  const contenders = hall.fighters.slice(3, 9);

  const [bestHunt, ...otherHunts] = hall.hunts.slice(0, 4);

  const guessers = hall.guessers.filter((g) => Number.isFinite(g.closest)).slice(0, 5);
  const widest = Math.max(1, ...guessers.map((g) => g.closest));

  const card = hall.bingo.slice(0, 9);

  const wall = hall.slots.slice(0, 9);

  // Kick profile pictures for the viewers named on this page.
  const faces = await facesFor(
    [crown?.player, ...shelf.map((h) => h.player), ...payouts.map((h) => h.player), ...[...podium, ...contenders, ...guessers, ...card].map((x) => x.name)],
    peopleIn({ hunts, battles, bingos, calls: calls.calls }),
  );

  return (
    <div className="wrap page hof">
      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Hall of Fame</h1>
          <p className="page-lede">
            Every record set on stream, worked out from the hunts, battles, bingo boards and slot calls kept on this site. Nothing here is
            typed in by hand: a bigger hit takes its place the moment it lands.
          </p>
        </div>
      </header>

      {/* The running count, as one line of figures. */}
      <dl className="hof-tally">
        <div>
          <dd>{formatCount(totals.bonuses)}</dd>
          <dt>{totals.bonuses === 1 ? 'Bonus Opened' : 'Bonuses Opened'}</dt>
        </div>
        <div>
          <dd>{money(totals.huntWinnings)}</dd>
          <dt>Paid in Hunts</dt>
        </div>
        <div>
          <dd>{formatCount(totals.matches)}</dd>
          <dt>{totals.matches === 1 ? 'Battle Match' : 'Battle Matches'}</dt>
        </div>
        <div>
          <dd>{formatCount(totals.calls)}</dd>
          <dt>{totals.calls === 1 ? 'Slot Call Played' : 'Slot Calls Played'}</dt>
        </div>
        <div>
          <dd>{formatCount(totals.squares)}</dd>
          <dt>{totals.squares === 1 ? 'Bingo Square Paid' : 'Bingo Squares Paid'}</dt>
        </div>
      </dl>

      {/* The record of records: the most any one bonus has paid over its bet. */}
      {crown ? (
        <section className="hof-crown" aria-labelledby="hof-crown-title">
          <Art name="hat" className="hof-crown-hat" />
          <h2 id="hof-crown-title">The Biggest Hit on Record</h2>
          <p className="hof-crown-figure">{formatMult(crown.mult)}</p>
          <div className="hof-crown-what">
            <SlotThumb name={crown.slot || '?'} src={crown.image} />
            <p>
              <b>{crown.slot || 'Slot not noted'}</b>
              <span>
                <WhoWhere hit={crown} faces={faces} />
              </span>
            </p>
          </div>
          <p className="hof-crown-facts">
            {[SOURCE[crown.source], crown.payout !== null && crown.bet !== null ? `${money(crown.payout)} from a ${money(crown.bet)} bet` : '', day(crown.at)]
              .filter(Boolean)
              .join(', ')}
          </p>
          <Link className="btn btn-small btn-dark" href={crown.href}>
            See where it happened
          </Link>
        </section>
      ) : (
        <section className="hof-crown hof-crown--empty" aria-labelledby="hof-crown-title">
          <Art name="chest-shut" className="hof-crown-chest" />
          <h2 id="hof-crown-title">No Record Yet</h2>
          <p className="hof-crown-facts">
            The first bonus paid on stream sets it. Hunts, battles, bingo and slot calls all count
            {kick ? (
              <>
                : watch them happen at{' '}
                <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
                  {kick}
                </a>
              </>
            ) : null}
            .
          </p>
        </section>
      )}

      {/* The chase: the next three as framed pictures, the six after them as a trail of tiles. */}
      <Section id="chase" title="The Chase" note="The hits closest to taking the record: what one bonus paid over its bet, anywhere on stream.">
        {shelf.length === 0 ? (
          <Empty
            text={crown ? 'Only one hit is on record so far. The next one starts the chase.' : 'No bonus has been paid on record yet.'}
            href="/bonus-hunts"
            link="Follow the next hunt"
          />
        ) : (
          <div className="hof-chase">
            <ol className="hof-shelf" start={2}>
              {shelf.map((h, i) => (
                <li key={`${h.source}-${h.where}-${h.slot}-${i}`}>
                  <Link href={h.href}>
                    <span className="hof-shelf-place">{ordinal(i + 2)}</span>
                    <SlotThumb name={h.slot || '?'} src={h.image} className="hof-shelf-art" />
                    <b className="hof-shelf-mult">{formatMult(h.mult)}</b>
                    <span className="hof-shelf-slot">{h.slot || 'Slot not noted'}</span>
                    <span className="hof-shelf-where">
                      <WhoWhere hit={h} faces={faces} />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
            {trail.length > 0 && (
              <ol className="hof-trail" start={5}>
                {trail.map((h, i) => (
                  <li key={`${h.source}-${h.where}-${h.slot}-${i}`}>
                    <Link href={h.href} title={[h.slot, whoWhere(h)].filter(Boolean).join(': ')}>
                      <SlotThumb name={h.slot || '?'} src={h.image} className="hof-trail-art" />
                      <b>{formatMult(h.mult)}</b>
                      <span>{h.slot || 'Slot not noted'}</span>
                      <i>{ordinal(i + 5)}</i>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </Section>

      <div className="hof-pair">
        {/* Dollars, as bars measured against the biggest. */}
        <Section id="payouts" title="Biggest Payouts" note="The most one bonus has paid in dollars. Battles keep the multiplier only, so they are not counted here.">
          {payouts.length === 0 ? (
            <Empty text="No payout is on record yet." href="/calls" link="See the slot calls" />
          ) : (
            <ol className="hof-bars">
              {payouts.map((h, i) => (
                <li key={`${h.source}-${h.where}-${h.slot}-${i}`}>
                  <Link href={h.href}>
                    <SlotThumb name={h.slot || '?'} src={h.image} />
                    <span className="hof-bar-text">
                      <b>{h.slot || 'Slot not noted'}</b>
                      <i>
                        <WhoWhere hit={h} faces={faces} />
                      </i>
                    </span>
                    <span className="hof-bar-figure">
                      <b>{money(h.payout ?? 0)}</b>
                      <i>{formatMult(h.mult)}</i>
                    </span>
                    <span className="hof-bar" aria-hidden>
                      <span style={{ width: `${topPayout > 0 ? Math.max(4, ((h.payout ?? 0) / topPayout) * 100) : 0}%` }} />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Section>

        {/* The battle champions, on a podium. */}
        <Section id="champions" title="Battle Champions" note="Titles first, then matches won. A title is winning the final of a bracket.">
          {podium.length === 0 ? (
            <Empty text="No battle match has been decided yet." href="/battles" link="See the battles" />
          ) : (
            <>
              <ol className="hof-podium">
                {podium.map((f, i) => (
                  <li key={f.name} data-place={i + 1}>
                    <Avatar name={f.name} src={faceOf(faces, f.name)} className="hof-podium-face" />
                    <b>{f.name}</b>
                    <span className="hof-podium-count">{f.titles > 0 ? plural(f.titles, 'title') : plural(f.wins, 'win')}</span>
                    <i>
                      Won {f.wins} of {plural(f.played, 'match', 'matches')}
                      {f.best !== null ? `, best ${formatMult(f.best)}` : ''}
                    </i>
                    <span className="hof-plinth" aria-hidden>
                      {i + 1}
                    </span>
                  </li>
                ))}
              </ol>
              {contenders.length > 0 && (
                <ol className="hof-also" start={4}>
                  {contenders.map((f) => (
                    <li key={f.name}>
                      <Avatar name={f.name} src={faceOf(faces, f.name)} />
                      <b>{f.name}</b>
                      <span>{f.titles > 0 ? plural(f.titles, 'title') : plural(f.wins, 'win')}</span>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </Section>
      </div>

      <div className="hof-pair">
        {/* The best hunt, as its ticket. */}
        <Section id="hunts" title="Biggest Hunt" note="The finished bonus hunt whose bonuses paid the most in total, and how that left the balance.">
          {!bestHunt ? (
            <Empty text="No hunt has finished yet." href="/bonus-hunts" link="See the bonus hunts" />
          ) : (
            <>
              <Link className="hof-ticket" href={bestHunt.href}>
                <span className="hof-ticket-stub">
                  Hunt
                  <b>#{bestHunt.number}</b>
                </span>
                <span className="hof-ticket-body">
                  <b className="hof-ticket-name">{bestHunt.name}</b>
                  <span className="hof-ticket-figure">{money(bestHunt.final)}</span>
                  <span className="hof-ticket-facts">
                    {plural(bestHunt.bonuses, 'bonus', 'bonuses')}, {bestHunt.profit >= 0 ? 'up' : 'down'} {money(Math.abs(bestHunt.profit))} on a{' '}
                    {money(bestHunt.start)} start
                    {bestHunt.x !== null ? `, ${formatMult(bestHunt.x)} overall` : ''}
                  </span>
                  {day(bestHunt.at) && <span className="hof-ticket-day">{day(bestHunt.at)}</span>}
                </span>
              </Link>
              {otherHunts.length > 0 && (
                <ol className="hof-ticket-more" start={2}>
                  {otherHunts.map((h) => (
                    <li key={h.id}>
                      <Link href={h.href}>
                        <span>
                          #{h.number} {h.name}
                        </span>
                        <b>{money(h.final)}</b>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </Section>

        {/* How near each guesser has come: a pin on a line that starts at the exact figure. */}
        <Section id="guessers" title="Sharpest Guessers" note="How near each viewer has come to a hunt's final balance. The ring is the exact figure: the closer the pin, the better the guess.">
          {guessers.length === 0 ? (
            <Empty text="No hunt with guesses has finished yet." href="/bonus-hunts" link="Guess on the next hunt" />
          ) : (
            <ol className="hof-marks">
              {guessers.map((g) => (
                <li key={g.name}>
                  <Avatar name={g.name} src={faceOf(faces, g.name)} />
                  <span className="hof-mark-who">
                    <b>{g.name}</b>
                    <i>
                      {g.wins > 0 ? `${plural(g.wins, 'hunt')} won` : plural(g.guesses, 'guess', 'guesses')}
                      {g.berries > 0 ? `, ${formatCount(g.berries)} Berries` : ''}
                    </i>
                  </span>
                  <b className="hof-mark-off">{money(g.closest)} off</b>
                  <span className="hof-mark-track" aria-hidden>
                    <span style={{ left: `${(g.closest / widest) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>

      {/* The bingo winners, laid out as a bingo card of their own. */}
      <Section id="bingo" title="Bingo Lines" note="Who has held a square on a winning line. Each stamp is one of their squares that was paid.">
        {card.length === 0 ? (
          <Empty text="No bingo square has been paid yet." href="/bingo" link="See the bingo board" />
        ) : (
          <ol className="hof-card">
            {card.map((b) => (
              <li key={b.name} data-line={b.lines > 0 || undefined}>
                <Avatar name={b.name} src={faceOf(faces, b.name)} />
                <b>{b.name}</b>
                <span className="hof-card-lines">{b.lines > 0 ? plural(b.lines, 'line') : 'No line yet'}</span>
                <span className="hof-card-stamps" role="img" aria-label={plural(b.squares, 'paid square')}>
                  {Array.from({ length: Math.min(b.squares, 9) }, (_, i) => (
                    <span key={i} />
                  ))}
                  {b.squares > 9 && <i>+{b.squares - 9}</i>}
                </span>
              </li>
            ))}
            {/* The last row is filled out, so the card keeps its shape. */}
            {Array.from({ length: (3 - (card.length % 3)) % 3 }, (_, i) => (
              <li key={`open-${i}`} data-open aria-hidden>
                Open square
              </li>
            ))}
          </ol>
        )}
      </Section>

      {/* The slots chat picks most, as a wall of their pictures. */}
      <Section
        id="slots"
        title="Chat's Favourite Slots"
        note="The slots viewers pick most, across slot calls, battle entries and bingo entries. The stripe under each shows where its picks came from."
      >
        {wall.length === 0 ? (
          <Empty text="Nobody has picked a slot yet." href="/calls" link="Call the first one" />
        ) : (
          <>
            <ol className="hof-wall">
              {wall.map((s, i) => (
                <li key={s.slot.toLowerCase()}>
                  <SlotThumb name={s.slot} src={s.image} className="hof-wall-art" />
                  <span className="hof-wall-picks">{plural(s.picks, 'pick')}</span>
                  <span className="hof-wall-text">
                    <b>{s.slot}</b>
                    {/* The big tile has room for both facts; a small one says the one that matters more. */}
                    <i>
                      {i === 0
                        ? [s.matches > 0 ? `won ${s.matchWins} of ${plural(s.matches, 'match', 'matches')}` : '', s.best !== null ? `best ${formatMult(s.best)}` : '']
                            .filter(Boolean)
                            .join(', ')
                        : s.best !== null
                          ? `best ${formatMult(s.best)}`
                          : s.matches > 0
                            ? `won ${s.matchWins} of ${s.matches}`
                            : ''}
                    </i>
                  </span>
                  <span
                    className="hof-wall-split"
                    role="img"
                    aria-label={`${plural(s.from.call, 'slot call')}, ${plural(s.from.battle, 'battle entry', 'battle entries')}, ${plural(s.from.bingo, 'bingo entry', 'bingo entries')}`}
                    style={{ '--call': s.from.call, '--battle': s.from.battle, '--bingo': s.from.bingo } as CSSProperties}
                  >
                    <span data-from="call" />
                    <span data-from="battle" />
                    <span data-from="bingo" />
                  </span>
                </li>
              ))}
            </ol>
            <p className="hof-legend">
              <span data-from="call">Slot Calls</span>
              <span data-from="battle">Battle Entries</span>
              <span data-from="bingo">Bingo Entries</span>
            </p>
          </>
        )}
      </Section>

      <p className="hof-foot">
        Every figure on this page comes from results entered on stream. If one looks wrong, tell {SITE.name} or a mod and it will be put right at
        the source.
      </p>
    </div>
  );
}
