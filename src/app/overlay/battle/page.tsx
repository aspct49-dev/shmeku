import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Art } from '@/components/art';
import { BattleBracket, bracketStart } from '@/components/overlay/BattleBracket';
import { BATTLE_VIEW, HOLD, readNumber, sizeOf, stillFresh, wordIn, type Query } from '@/components/overlay/catalog';
import { Chip, Frame, Head, SayInChat, longName, u } from '@/components/overlay/frame';
import { SlotArt } from '@/components/overlay/SlotArt';
import { championOf, currentMatch, formatMult, roundLabel, roundsIn } from '@/lib/bracket';
import type { Fighter } from '@/lib/types';
import { publicBattles } from '@/server/battles';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Slot Battle Overlay' };

function Side({ fighter, mult, lead, right }: { fighter: Fighter; mult: number | null; lead: boolean; right?: boolean }) {
  return (
    <div className="ov-side" data-right={right || undefined} data-lead={lead || undefined}>
      <SlotArt name={fighter.slot || fighter.name} src={fighter.image} />
      <div className="ov-side-text">
        <b data-long={longName(fighter.name)}>{fighter.name}</b>
        <span>{fighter.slot || 'Slot to be picked'}</span>
      </div>
      {/* Keyed on the figure, so a multiplier pops once when it is entered. */}
      <span key={mult ?? 'none'} className={mult === null ? 'ov-side-mult' : 'ov-side-mult ov-pop'} data-none={mult === null || undefined}>
        {mult === null ? 'Bonus to come' : formatMult(mult)}
      </span>
    </div>
  );
}

/**
 * /overlay/battle: the match on now as a versus card; the champion for a few
 * minutes once the final is decided (?hold=minutes, 10 unless said); how to
 * enter while a battle is taking entries. ?view=bracket draws the whole
 * bracket for a 1920 by 1080 scene instead, when it has 16 players or fewer
 * left to show (see BattleBracket); otherwise the card, top centre.
 */
export default async function BattleOverlay({ searchParams }: { searchParams: Promise<Query> }) {
  const [q, battles] = await Promise.all([searchParams, publicBattles()]);
  const hold = readNumber(q, HOLD);
  // A champion just crowned has the screen for its few minutes, then the battle with a match to play, then one taking entries.
  const battle =
    battles.find((b) => b.status === 'complete' && stillFresh(b.completedAt, hold)) ??
    battles.find((b) => b.status === 'live' && currentMatch(b.matches)) ??
    battles.find((b) => b.status === 'open') ??
    null;
  if (!battle) return null;

  const wide = wordIn(q, BATTLE_VIEW.key) === 'bracket';
  const size = sizeOf('battle', q);
  const title = `#${battle.number} ${battle.name}`;
  /** The card at its own size: the whole frame, or set into the wide scene. */
  const card = (children: ReactNode) => (
    <Frame name="battle" size={size}>
      {wide ? (
        <div className="ov-inset" style={{ width: u(784) }}>
          {children}
        </div>
      ) : (
        children
      )}
    </Frame>
  );

  if (battle.status === 'open')
    return card(
      <>
        <Head title={title}>
          <SayInChat command="!join" then="and a slot" />
        </Head>
        <section className="ov-card ov-in">
          <Art name="chest-shut" className="ov-card-pic" eager />
          <div className="ov-card-text">
            <span className="ov-label">
              <i className="ov-dot" aria-hidden />
              Entries are open
            </span>
            <b className="ov-title">
              {battle.entrants.length} entered for {battle.size} places
            </b>
            <span className="ov-sub">{battle.prize ? `Prize: ${battle.prize}. Drawn at random, single knockout` : 'Drawn at random, single knockout'}</span>
          </div>
        </section>
      </>,
    );

  const rounds = roundsIn(battle.matches);
  const champion = championOf(battle.matches);
  const match = currentMatch(battle.matches);

  if (wide && (champion || match)) {
    const start = bracketStart(battle.matches);
    if (start !== null)
      return (
        <Frame name="bracket" size={size} center>
          <BattleBracket battle={battle} start={start} />
        </Frame>
      );
  }

  if (champion)
    return card(
      <>
        <Head title={title}>{battle.prize && <Chip>Prize: {battle.prize}</Chip>}</Head>
        <section className="ov-champ ov-in">
          <Art name="chest-open" className="ov-champ-pic" eager />
          <div className="ov-card-text">
            <span className="ov-label">Champion</span>
            <b className="ov-champ-name" data-long={longName(champion.name)}>{champion.name}</b>
            <span className="ov-sub">{champion.slot ? `Won it on ${champion.slot}` : `Winner of ${battle.name}`}</span>
          </div>
        </section>
      </>,
    );

  // Live, but nobody is paired to play yet: nothing to show.
  if (!match) return null;

  // Both in: the higher multiplier leads, and a tie goes to the first drawn.
  const lead = match.mult1 !== null && match.mult2 !== null ? (match.mult1 >= match.mult2 ? 1 : 2) : 0;

  return card(
    <>
      <Head title={title}>
        {battle.prize && <Chip>Prize: {battle.prize}</Chip>}
        <Chip tone="live">{roundLabel(match.round, rounds)}</Chip>
      </Head>
      <section key={match.id} className="ov-versus ov-in">
        <Side fighter={match.player1} mult={match.mult1} lead={lead === 1} />
        <span className="ov-vs" aria-hidden>
          vs
        </span>
        <Side fighter={match.player2} mult={match.mult2} lead={lead === 2} right />
      </section>
    </>,
  );
}
