import type { Metadata } from 'next';

import { Podium, PrizeCard, Ranking } from '@/components/board';
import { ANNOUNCED_ON } from '@/components/channels';
import { CopyCode } from '@/components/CopyCode';
import { Countdown } from '@/components/Countdown';
import { Loop } from '@/components/Loop';
import { RoobetButton } from '@/components/RoobetButton';
import { RulesDialog } from '@/components/RulesDialog';
import { dayLabel, formatCount, formatMoney, monthLabel, ordinal } from '@/lib/format';
import { inSeason, seasonAt } from '@/lib/season';
import { BOARD, PAID_PLACES, PRIZE_POOL, ROOBET } from '@/lib/site';
import { currentPeriod, getStandings, previousPeriod } from '@/lib/standings';

import '../leaderboard.css';

export const metadata: Metadata = {
  title: 'Leaderboard',
  description: `The ${formatMoney(PRIZE_POOL)} monthly leaderboard on ${ROOBET.name} under code ${ROOBET.code}: who is ahead, and what each of the top ${PAID_PLACES} places pays.`,
  alternates: { canonical: '/leaderboard' },
};

// One Roobet read a minute, however many people are watching.
export const revalidate = 60;

/** Rows listed under the posters. A board has a long tail; the page need not. */
const MAX_ROWS = 47;

export default async function LeaderboardPage() {
  const period = currentPeriod();
  const before = previousPeriod(period);
  const [standings, last] = await Promise.all([getStandings(period), before ? getStandings(before) : null]);

  const { entrants } = standings;
  const rest = entrants.slice(3, 3 + MAX_ROWS);
  const unlisted = entrants.length - 3 - rest.length;
  const offset = BOARD.utcOffsetHours;
  const opens = dayLabel(period.start, offset);
  const closes = dayLabel(period.end, offset);
  // Only a table Roobet actually returned is shown as a result.
  const winners = last?.source === 'live' ? last.entrants.slice(0, PAID_PLACES) : [];

  return (
    <div className="lb">
      <section className="lb-hero">
        <Loop name={inSeason('flag', seasonAt())} className="lb-sky" priority />
        <div className="lb-hero-inner">
          <div className="lb-head">
            <h1 className="lb-title">
              <span className="lettering">{formatMoney(PRIZE_POOL)} Monthly</span>
              <b className="lettering">Leaderboard</b>
            </h1>

            <p className="lb-countdown">
              <Countdown endsAt={period.end.toISOString()} />
            </p>

            <div className="lb-actions">
              <CopyCode code={ROOBET.code} />
              <RoobetButton />
            </div>
          </div>

          {standings.source === 'sample' && (
            <p className="lb-notice">
              <span>
                <b>Sample data.</b> These players are invented so the layout can be seen. Set{' '}
                <code>ROOBET_API_TOKEN</code> in <code>.env</code> for live standings.
              </span>
            </p>
          )}

          <Podium entrants={entrants} />

          <RulesDialog>
            <ol>
              <li>
                Play on <b>{ROOBET.name}</b> with an account registered under code <b>{ROOBET.code}</b>. There is nothing
                else to enter.
              </li>
              <li>
                Players are ranked by what they{' '}
                <b>
                  wager from {opens} to {closes}
                </b>
                . The month runs on {BOARD.zone}, and everyone starts again from zero when it turns.
              </li>
              {BOARD.weighted && (
                <li>
                  The board counts {ROOBET.name}&apos;s <b>weighted</b> wager: a game returning 97% or less counts in
                  full, one between 97% and 99% counts at half, and one at 99% or above counts at a tenth. The weighting
                  is {ROOBET.name}&apos;s and applies to everyone alike.
                </li>
              )}
              <li>
                When the month closes, the <b>top {PAID_PLACES}</b> are paid:{' '}
                {BOARD.prizes.map((prize, i) => (
                  <span key={i}>
                    {i > 0 && ', '}
                    {ordinal(i + 1)} <b>{formatMoney(prize)}</b>
                  </span>
                ))}
                . That is {formatMoney(PRIZE_POOL)} in all.
              </li>
              <li>
                Winners are announced on {ANNOUNCED_ON}. You must be 18 or over, and abuse of the leaderboard forfeits
                a place.
              </li>
            </ol>
          </RulesDialog>
        </div>
      </section>

      <section className="wrap lb-body">
        {rest.length > 0 ? (
          <>
            <Ranking entrants={rest} from={4} />
            <p className="lb-foot">
              {unlisted > 0 && `And ${formatCount(unlisted)} more players further down. `}
              {formatCount(entrants.length)} players on the board. Updated every minute.
            </p>
          </>
        ) : entrants.length > 0 ? (
          <p className="lb-foot">
            {formatCount(entrants.length)} {entrants.length === 1 ? 'player' : 'players'} on the board. Updated every
            minute.
          </p>
        ) : (
          <p className="lb-empty">
            <b>{standings.source === 'empty' ? 'Standings unavailable' : 'No wagers yet'}</b>
            {standings.source === 'empty'
              ? `${ROOBET.name} could not be reached just now. The board will show again shortly; nobody's place is affected.`
              : `The first wager under code ${ROOBET.code} takes first place.`}
          </p>
        )}
      </section>

      <section className="section wrap lb-prizes">
        <div className="center-head">
          <h2>{monthLabel(period, offset)}&apos;s Treasure</h2>
          <p>
            {formatMoney(PRIZE_POOL)} between the top {PAID_PLACES}, paid once the month closes at 12:00 AM {BOARD.zone}{' '}
            on {closes}.
          </p>
        </div>
        <ol className="prizes">
          {BOARD.prizes.map((prize, i) => (
            <PrizeCard key={i} place={i + 1} prize={prize} />
          ))}
        </ol>
      </section>

      {before && winners.length > 0 && (
        <section className="section wrap lb-prizes">
          <div className="center-head">
            <h2>{monthLabel(before, offset)}&apos;s Winners</h2>
            <p>Where the month finished, and what each place was paid.</p>
          </div>
          <ol className="prizes">
            {winners.map((winner, i) => (
              <PrizeCard key={i} place={i + 1} prize={BOARD.prizes[i]} winner={winner} />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
