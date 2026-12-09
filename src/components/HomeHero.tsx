import Link from 'next/link';

import { formatMoney } from '@/lib/format';
import { inSeason, type Season } from '@/lib/season';
import { BOARD, PAID_PLACES, PRIZE_POOL, ROOBET, SITE } from '@/lib/site';
import { Art } from './art';
import { Loop } from './Loop';
import { RoobetButton } from './RoobetButton';

/**
 * Open sea under a clear sky, with the ship riding the swell and the name
 * across the sky above her. The scene is one looping film; the name sits over
 * the part of the sky the picture leaves empty for it.
 *
 * On the front page the name is the wordmark, a picture whose alt text is the
 * name. Anywhere else (the 404) it is a word set in the display face.
 *
 * Below it is the dock: a plank along the top, and on its face the pitch and
 * the two ways on.
 */
export function Seascape({ word, mark = false, season = null }: { word: string; mark?: boolean; season?: Season | null }) {
  return (
    <section className="hero">
      <Loop name={inSeason('hero', season)} priority />
      {/* Snow over the Christmas scene: three sheets of flakes, far to near (see .hero-snow). */}
      {season === 'christmas' && (
        <div className="hero-snow" aria-hidden>
          <i />
          <i />
          <i />
        </div>
      )}
      {mark ? (
        <h1 className="hero-mark">
          <Art name="wordmark" alt={word} eager />
        </h1>
      ) : (
        <h1 className="hero-word">{word}</h1>
      )}
    </section>
  );
}

export function HomeHero({ season = null }: { season?: Season | null }) {
  return (
    <>
      <Seascape word={SITE.name} mark season={season} />

      <section className="dock">
        <div className="dock-plank" aria-hidden />
        <div className="wrap dock-inner">
          <p className="dock-pitch">
            <b>{formatMoney(PRIZE_POOL)} leaderboard, every month.</b> The top {PAID_PLACES} wagerers on {ROOBET.name}{' '}
            under code <b className="dock-code">{ROOBET.code}</b> share it, and first place takes{' '}
            {formatMoney(BOARD.prizes[0])}.
          </p>
          <div className="dock-actions">
            <Link className="btn btn-dark" href="/leaderboard">
              View leaderboard
            </Link>
            <RoobetButton verb="Play" />
          </div>
        </div>
      </section>
    </>
  );
}
