import Link from 'next/link';

import { formatMoney, ordinal } from '@/lib/format';
import { BOARD, PAID_PLACES, PRIZE_POOL, ROOBET } from '@/lib/site';
import { Art } from './art';
import { CopyCode } from './CopyCode';
import { RoobetButton } from './RoobetButton';

/** Where the three stops fall on the map, in % of its width and height. */
const PINS: [number, number][] = [
  [21.1, 43.5],
  [52.5, 54.6],
  [82.2, 44.4],
];

/**
 * How to get on the leaderboard, drawn as the thing it resembles: a treasure
 * map with a course marked on it. The map already has three stops on its
 * dashed line, a harbour, a rock and an X, so each step is pinned to one and
 * spelt out underneath in the same order. The first step carries the code
 * itself, and the way in to Roobet closes the section.
 *
 * (This was two sections, the offer and the route. Now that the standings and
 * the prizes are shown higher up the page, they say it once, here.)
 */
export function Crew() {
  return (
    <section className="section wrap" id="crew">
      <div className="center-head">
        <h2>Join the Crew</h2>
        <p>Three stops to the {formatMoney(PRIZE_POOL)} leaderboard. No forms, no entry fee, nothing to claim.</p>
      </div>

      <div className="hm-route">
        <div className="hm-route-map">
          <Art name="map" alt="A treasure map. A dashed red course runs from a harbour island, past a rock shaped like a skull, to an X on a far island." />
          {PINS.map(([left, top], i) => (
            <span key={i} className="hm-route-pin" style={{ left: `${left}%`, top: `${top}%` }} aria-hidden>
              {i + 1}
            </span>
          ))}
        </div>

        <ol className="hm-route-stops">
          <li>
            <span className="hm-route-mark" aria-hidden>
              1
            </span>
            <h3>Sign Up Under the Code</h3>
            <p>Make your {ROOBET.name} account through the link on this site, or enter the code when you register. That is the whole entry.</p>
            <CopyCode code={ROOBET.code} />
          </li>
          <li>
            <span className="hm-route-mark" aria-hidden>
              2
            </span>
            <h3>Wager, and Climb the Board</h3>
            <p>What you wager in a calendar month is your place on it. The leaderboard shows where you stand, and who is ahead.</p>
          </li>
          <li>
            <span className="hm-route-mark" aria-hidden>
              3
            </span>
            <h3>
              The Top {PAID_PLACES} Share {formatMoney(PRIZE_POOL)}
            </h3>
            <p>
              When the month closes, the top {PAID_PLACES} are paid: {formatMoney(BOARD.prizes[0])} for first place, down to{' '}
              {formatMoney(BOARD.prizes[PAID_PLACES - 1])} for {ordinal(PAID_PLACES)}.
            </p>
          </li>
        </ol>

        <div className="hm-route-go">
          <RoobetButton verb="Sign up on" />
          <Link className="btn btn-dark" href="/leaderboard">
            See who is ahead
          </Link>
        </div>
      </div>
    </section>
  );
}
