import type { Metadata } from 'next';
import Link from 'next/link';

import { Avatar, Who } from '@/components/Avatar';
import { Art } from '@/components/art';
import { SlotThumb } from '@/components/SlotPicker';
import { HuntGuess, LiveRefresh } from '@/components/StreamActions';
import { PageScene } from '@/components/PageScene';
import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatCount, formatMoney } from '@/lib/format';
import { bonusMultiplier, huntStats, sortedGuesses } from '@/lib/hunt';
import { SITE, SOCIALS } from '@/lib/site';
import type { Guess, Hunt } from '@/lib/types';
import { getSession } from '@/server/auth';
import { facesFor } from '@/server/faces';
import { allHunts } from '@/server/hunts';

import '../features.css';
import '../stream.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Bonus Hunts',
  description: `Follow every bonus from ${SITE.name}'s stream as it is opened, with live totals, the break-even and the biggest hits.`,
};

const money = (n: number | null) => (n === null ? '–' : formatMoney(n, { cents: true }));
const STAGE = { collecting: 'Collecting bonuses', opening: 'Opening now', finished: 'Finished' } as const;

function Fact({ label, value, tone }: { label: string; value: string; tone?: 'gold' | 'up' | 'down' }) {
  return (
    <div data-tone={tone}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Guess the final balance: the pitch and the form on one side, the board on the other. */
function Guessing({ hunt, sessionId, sessionName, faces }: { hunt: Hunt; sessionId: string | null; sessionName: string | null; faces: Faces }) {
  // A guess made with !guess in chat carries the same Kick name.
  const isMine = (g: Guess) => sessionId !== null && (g.userId === sessionId || g.name.toLowerCase() === sessionName);
  const mine = hunt.guesses.find(isMine)?.amount ?? null;
  return (
    <section className="stage event-block guessing" aria-label="Guess the final balance">
      <div className="guessing-pitch">
        <h3>Call the Final Balance</h3>
        <p>
          {hunt.status === 'collecting'
            ? 'Guess what the bonuses will pay in total. Guessing closes when the first bonus is opened.'
            : 'Guesses are locked. It is down to the bonuses now.'}{' '}
          {hunt.guessPrize > 0 ? (
            <>
              Closest wins{' '}
              <b>
                <Art name="coin" className="berry" />
                {formatCount(hunt.guessPrize)} Berries
              </b>
              ; a tie goes to whoever guessed first.
            </>
          ) : (
            'A tie goes to whoever guessed first.'
          )}
        </p>
        {hunt.status === 'collecting' && <HuntGuess huntId={hunt.id} mine={mine} signedIn={sessionId !== null} />}
      </div>

      <div className="guessing-board">
        <h3>
          {formatCount(hunt.guesses.length)} {hunt.guesses.length === 1 ? 'guess' : 'guesses'}, lowest to highest
        </h3>
        {hunt.guesses.length === 0 ? (
          <p className="quiet">No guesses yet.</p>
        ) : (
          <ol className="ledger ledger--tight">
            {sortedGuesses(hunt.guesses).map((g) => (
              <li key={g.userId} data-mine={isMine(g) || undefined}>
                <span className="ledger-main">
                  <Avatar name={g.name} src={faceOf(faces, g.name)} />
                  <b>{g.name}</b>
                </span>
                <span className="ledger-side">{money(g.amount)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function HuntView({ hunt, sessionId, sessionName, faces }: { hunt: Hunt; sessionId: string | null; sessionName: string | null; faces: Faces }) {
  const s = huntStats(hunt);
  const current = s.current >= 0 ? hunt.bonuses[s.current] : null;
  const up = s.profit >= 0;

  return (
    <>
      <div className="event-head">
        <h2>
          #{hunt.number} {hunt.name}
        </h2>
        <span className="tag" data-live={hunt.status === 'opening' || undefined}>
          {STAGE[hunt.status]}
        </span>
      </div>

      <dl className="facts">
        <Fact label="Start Cost" value={money(hunt.startBalance)} />
        <Fact label="Winnings" value={money(s.totalWon)} tone="gold" />
        <Fact label="Profit or Loss" value={s.opened ? `${up ? '+' : '−'}${money(Math.abs(s.profit))}` : '–'} tone={s.opened ? (up ? 'up' : 'down') : undefined} />
        <Fact label={s.opened && s.remaining ? 'Needed to Break Even' : 'Break-Even'} value={formatMult(s.opened && s.remaining ? s.liveBreakEven : s.breakEven)} />
      </dl>

      {current && (
        <div className="now-row">
          <SlotThumb name={current.game} src={current.image} />
          <div className="now-mid">
            <span className="now-label">
              <span className="live-dot" aria-hidden />
              Opening now, bonus {s.current + 1} of {s.count}
            </span>
            <span className="now-title">{current.game}</span>
            <span className="now-meta">{[current.provider, `${money(current.bet)} bet`, current.badge].filter(Boolean).join(', ')}</span>
          </div>
          {s.liveBreakEven !== null && (
            <div className="now-side">
              <span>Needs</span>
              <b>{formatMult(s.liveBreakEven)}</b>
            </div>
          )}
        </div>
      )}

      {hunt.status === 'finished' && s.opened > 0 && (
        <p className="result" data-up={up || undefined} data-down={!up || undefined}>
          Finished on <b>{money(s.totalWon)}</b>: {up ? 'a profit of' : 'down'} <b>{money(Math.abs(s.profit))}</b> ({formatMult(s.totalX)} overall).
          {hunt.winner && (
            <>
              {' '}
              Closest guess:{' '}
              <b>
                <Who name={hunt.winner.name} src={faceOf(faces, hunt.winner.name)} />
              </b>{' '}
              with {money(hunt.winner.amount)}
              {hunt.winner.paid > 0 && (
                <>
                  , for <Art name="coin" className="berry" />
                  <b>{formatCount(hunt.winner.paid)} Berries</b>
                </>
              )}
              .
            </>
          )}
        </p>
      )}

      {hunt.guessing && hunt.status !== 'finished' && <Guessing hunt={hunt} sessionId={sessionId} sessionName={sessionName} faces={faces} />}

      <div className="list-head">
        <h3>Bonuses</h3>
        <span>
          {s.opened}/{s.count} opened
        </span>
      </div>
      {hunt.bonuses.length === 0 ? (
        <p className="quiet">Bonuses show here as they are collected.</p>
      ) : (
        <>
          <div className="bonus-head" aria-hidden>
            <span>#</span>
            <span>Slot</span>
            <span className="bonus-r">Bet</span>
            <span className="bonus-r">Payout</span>
            <span className="bonus-r">Multi</span>
          </div>
          <ol className="bonus-rows">
            {hunt.bonuses.map((b, i) => {
              const x = bonusMultiplier(b);
              const now = i === s.current;
              const best = s.bestWin?.id === b.id;
              const lucky = s.luckyWin?.id === b.id;
              return (
                <li key={b.id} className="bonus-row" data-now={now || undefined} data-waiting={(b.payout === null && !now) || undefined}>
                  <span className="bonus-n">{i + 1}</span>
                  <span className="bonus-slot">
                    <SlotThumb name={b.game} src={b.image} />
                    <span className="bonus-text">
                      <span className="bonus-game">
                        <b>{b.game}</b>
                        {b.badge && <span className="tagchip">{b.badge}</span>}
                        {(best || lucky) && (
                          <span className="tagchip" data-tone="gold">
                            {best && lucky ? 'Best and lucky' : best ? 'Best win' : 'Lucky win'}
                          </span>
                        )}
                      </span>
                      {(b.provider || b.note) && <i>{[b.provider, b.note].filter(Boolean).join(', ')}</i>}
                    </span>
                  </span>
                  <span className="bonus-r bonus-bet">{money(b.bet)}</span>
                  <span className="bonus-r bonus-pay" data-none={b.payout === null || undefined}>
                    {now ? (
                      <span className="tagchip" data-tone="now">
                        Now
                      </span>
                    ) : b.payout === null ? (
                      'Waiting'
                    ) : (
                      money(b.payout)
                    )}
                  </span>
                  <span className="bonus-r bonus-x" data-none={x === null || undefined} data-big={(x !== null && x >= 100) || undefined}>
                    {formatMult(x)}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </>
  );
}

export default async function BonusHuntsPage({ searchParams }: { searchParams: Promise<{ h?: string }> }) {
  const [{ h: picked }, session, hunts] = await Promise.all([searchParams, getSession(), allHunts()]);
  // The hunt in progress leads, else the newest; an older one is a tab away.
  const current = hunts.find((x) => x.status !== 'finished') ?? hunts[0] ?? null;
  const hunt = hunts.find((x) => x.id === picked) ?? current;

  const others = hunts.filter((x) => x.id !== hunt?.id).slice(0, 8);
  // Kick profile pictures for the guessers and the winner.
  const faces = hunt ? await facesFor([...hunt.guesses, hunt.winner]) : {};

  return (
    <div className="wrap page" data-skin="hunt">
      <PageScene name="hunt" />
      {hunt && hunt.status !== 'finished' && <LiveRefresh seconds={8} />}

      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Bonus Hunts</h1>
          <p className="page-lede">
            Every bonus from the stream, opened one by one. Type <b>!guess</b> and an amount in chat to call the final balance before the first
            one opens.
          </p>
        </div>
      </header>

      {!hunt ? (
        <p className="empty-sheet">
          <b>No Hunt Running</b>
          Hunts are run live on stream
          {SOCIALS.kick && (
            <>
              {' '}
              at{' '}
              <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
                {SOCIALS.kick.replace('https://', '')}
              </a>
            </>
          )}
          . Catch the next one and follow it here, bonus by bonus.
        </p>
      ) : (
        <>
          <HuntView hunt={hunt} sessionId={session?.id ?? null} sessionName={session?.kick.username.toLowerCase() ?? null} faces={faces} />
        </>
      )}

      {hunt && others.length > 0 && (
        <nav className="more" aria-label="More hunts">
          <h3>More Hunts</h3>
          <div className="tabs">
            {others.map((x) => (
              <Link key={x.id} href={x.id === current?.id ? '/bonus-hunts' : `/bonus-hunts?h=${x.id}`}>
                {x.status !== 'finished' && <i className="live-dot" aria-hidden />}
                <span>
                  #{x.number} {x.name}
                </span>
              </Link>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
