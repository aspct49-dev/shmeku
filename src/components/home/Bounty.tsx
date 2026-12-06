import Link from 'next/link';

import { formatCount, formatMoney, monthLabel, ordinal, type Period } from '@/lib/format';
import { BOARD, PAID_PLACES, PRIZE_POOL, ROOBET } from '@/lib/site';
import type { Standings } from '@/lib/standings';
import { Art } from '../art';
import { Countdown } from '../Countdown';
import { RoobetButton } from '../RoobetButton';

/**
 * The month's leaderboard as it stands: the seven paid places, who holds each
 * (masked, as on the leaderboard itself), what they have wagered and what the
 * place pays, with the time left on the clock. It hangs in the sky beside the
 * flag, the same flag the leaderboard page flies.
 *
 * A place nobody holds yet is an open seat: the prize is real either way.
 */
export function Bounty({ standings, period }: { standings: Standings; period: Period }) {
  const { entrants, source } = standings;
  const month = monthLabel(period, BOARD.utcOffsetHours);
  const chasing = entrants.length - PAID_PLACES;

  return (
    <section className="wrap hm-bounty" aria-labelledby="hm-bounty-title">
      <div className="hm-bounty-card">
        <div className="hm-bounty-sky" aria-hidden />

        <div className="hm-bounty-body">
          <h2 className="hm-bounty-title" id="hm-bounty-title">
            <b className="lettering">{formatMoney(PRIZE_POOL)}</b>
            <span className="lettering">{month}&apos;s Leaderboard</span>
          </h2>

          <p className="hm-bounty-clock">
            <span>Closes In</span>
            <Countdown endsAt={period.end.toISOString()} />
          </p>

          <ol className="hm-roll">
            {BOARD.prizes.map((prize, i) => {
              const e = entrants[i];
              return (
                <li key={i} data-first={i === 0 || undefined} data-open={!e || undefined}>
                  {i === 0 && <Art name="hat" className="hm-roll-hat" />}
                  <span className="hm-roll-place">{ordinal(i + 1)}</span>
                  <span className="hm-roll-name">{e ? e.name : 'Open seat'}</span>
                  <span className="hm-roll-wager">{e ? formatMoney(e.wagered) : ''}</span>
                  <b className="hm-roll-prize">{formatMoney(prize)}</b>
                </li>
              );
            })}
          </ol>

          <p className="hm-bounty-foot">
            {source === 'sample' ? (
              <>
                <b>Sample data.</b> These players are invented so the layout can be seen; live standings need the {ROOBET.name} token.
              </>
            ) : source === 'empty' ? (
              `${ROOBET.name} could not be reached just now. The standings will show again shortly; nobody's place is affected.`
            ) : entrants.length === 0 ? (
              `No wagers yet this month. The first one under code ${ROOBET.code} takes first place.`
            ) : chasing > 0 ? (
              `${formatCount(chasing)} more ${chasing === 1 ? 'player is' : 'players are'} chasing these ${PAID_PLACES}. Ranked by what is wagered on ${ROOBET.name} under code ${ROOBET.code}.`
            ) : (
              `Ranked by what is wagered on ${ROOBET.name} under code ${ROOBET.code}. ${PAID_PLACES - entrants.length > 0 ? 'There are paid places still open.' : ''}`
            )}
          </p>

          <div className="hm-bounty-actions">
            <Link className="btn btn-dark" href="/leaderboard">
              Full leaderboard
            </Link>
            <RoobetButton verb="Play" />
          </div>
        </div>
      </div>
    </section>
  );
}
