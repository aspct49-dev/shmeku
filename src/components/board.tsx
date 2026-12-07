import { formatMoney, ordinal } from '@/lib/format';
import { BOARD } from '@/lib/site';
import type { Entrant } from '@/lib/standings';
import { Art } from './art';
import { StarIcon, TrophyIcon } from './icons';
import { Loop } from './Loop';

/**
 * The pieces of the leaderboard: the wanted poster, the ranking row and the
 * prize chest.
 *
 * The top three are posters nailed to a noticeboard, because a bounty is what a
 * wager total looks like in this world: a name, a face, a sum. The sheet itself
 * is a picture (torn paper, WANTED across the top, an empty frame); the face is
 * a short loop in that frame, and everything that changes is real text set over it. Sizes inside a poster are in `em` of
 * the poster's own unit (see leaderboard.css), so it scales as one object from
 * its design size down to a phone.
 */

type Tone = 'gold' | 'silver' | 'bronze';
const TONES: Tone[] = ['gold', 'silver', 'bronze'];

/** What the top three are called on their posters. */
const TITLES = ['Pirate King', 'Emperor', 'Warlord'];

/**
 * The face on each poster. It is the rank's, not the player's: all the site
 * knows of a player is a masked name, so first place is always the same captain.
 */
const FACES = ['wanted-1', 'wanted-2', 'wanted-3'] as const;

const initial = (name: string) => (name.replace(/[^a-z0-9]/gi, '')[0] ?? '?').toUpperCase();

/* ----------------------------------------------------------------- posters */

export function Podium({ entrants }: { entrants: Entrant[] }) {
  // Second, first, third: the order the three hang in.
  const order = [1, 0, 2];
  return (
    <ol className="noticeboard">
      {order.map((i) => {
        const e = entrants[i];
        return (
          <li key={i} className={`pod tone--${TONES[i]}`} data-place={i + 1}>
            <div className="poster">
              <span className="poster-nail" aria-hidden />
              {i === 0 && <Art name="hat" className="poster-hat" />}
              <div className="poster-photo">
                <Loop name={e ? FACES[i] : 'wanted-open'} />
                <span className="poster-seal">
                  <span>{ordinal(i + 1)}</span>
                </span>
              </div>
              <div className="poster-body">
                <div className="poster-title">
                  <span>{TITLES[i]}</span>
                </div>
                <div className="poster-name">
                  <span>{e ? e.name : 'Open seat'}</span>
                </div>
                <div className="poster-bounty">
                  <span className="poster-bounty-k">Wagered</span>
                  <span className="poster-bounty-v">{e ? formatMoney(e.wagered) : '—'}</span>
                </div>
                <div className="poster-foot">
                  <b>{formatMoney(BOARD.prizes[i])}</b>
                  <i>prize</i>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------- table */

/** The places under the posters. A paid place carries its prize; the rest a dash. */
export function Ranking({ entrants, from }: { entrants: Entrant[]; from: number }) {
  return (
    <div className="rank" role="table" aria-label="Leaderboard standings">
      <div className="rank-head" role="row">
        <span role="columnheader">
          <TrophyIcon />
          Place
        </span>
        <span role="columnheader">Player</span>
        <span role="columnheader">Wagered</span>
        <span role="columnheader">
          <StarIcon />
          Prize
        </span>
      </div>
      {entrants.map((e, i) => {
        const place = from + i;
        const prize = BOARD.prizes[place - 1];
        return (
          <div className={prize ? 'rank-row rank-row--paid' : 'rank-row'} role="row" key={`${e.name}-${i}`}>
            <span role="cell">
              <span className="rank-place">#{place}</span>
            </span>
            <span role="cell" className="rank-user">
              <span className="rank-avatar" aria-hidden>
                {initial(e.name)}
              </span>
              <span className="rank-name">{e.name}</span>
            </span>
            <span role="cell" className="rank-wagered">
              {formatMoney(e.wagered, { cents: true })}
            </span>
            <span role="cell" className="rank-prize">
              {prize ? <b>{formatMoney(prize)}</b> : <i aria-label="No prize">—</i>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ chests */

/**
 * What one place pays. While the month runs it is a shut chest with the sum on
 * it; once the month has closed it is open, and carries whoever finished there.
 */
export function PrizeCard({ place, prize, winner }: { place: number; prize: number; winner?: Entrant }) {
  return (
    <li className={winner ? 'prize prize--won' : 'prize'}>
      <Art name={winner ? 'chest-open' : 'chest-shut'} className="prize-chest" />
      <span className="prize-label">{ordinal(place)} Place</span>
      {winner && <span className="prize-name">{winner.name}</span>}
      <span className="prize-sum">{formatMoney(prize)}</span>
      {winner && <span className="prize-foot">{formatMoney(winner.wagered)} wagered</span>}
    </li>
  );
}
