import Link from 'next/link';

import { formatMoney } from '@/lib/format';
import { BOARD, PAID_PLACES, PRIZE_POOL, ROOBET, SITE } from '@/lib/site';
import { Loop } from './Loop';
import { RoobetButton } from './RoobetButton';

/**
 * Open sea under a clear sky, with the ship riding the swell and the name
 * across the sky above her. The scene is one looping film; the name is real
 * text set over the part of the sky the picture leaves empty for it.
 *
 * Below it is the dock: a plank along the top, and on its face the pitch and
 * the two ways on.
 */
export function Seascape({ word }: { word: string }) {
  return (
    <section className="hero">
      <Loop name="hero" priority />
      <h1 className="hero-word">{word}</h1>
    </section>
  );
}

export function HomeHero() {
  return (
    <>
      <Seascape word={SITE.name} />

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
