import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { BattleBracket, bracketStart } from '@/components/overlay/BattleBracket';
import { BATTLE_VIEW, HOLD, readNumber, sizeOf, stillFresh, wordIn, type Query } from '@/components/overlay/catalog';
import { Chip, Frame, Head, SayInChat, longName, u } from '@/components/overlay/frame';
import { SlotArt } from '@/components/overlay/SlotArt';
import { championOf, currentMatch, formatMult, roundLabel, roundsIn } from '@/lib/bracket';
import { faceOf } from '@/lib/faces';
import type { Battle, Fighter, Match } from '@/lib/types';
import { publicBattles } from '@/server/battles';
import { facesFor } from '@/server/faces';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Slot Battle Overlay' };

/** A decided match keeps the card this long, so its result is seen before the next match takes over. */
const RESULT_SECONDS = 8;

/** The match decided a moment ago, while its result is still on show. */
function justDecided(battle: Battle): Match | null {
  const last = battle.decided;
  if (!last || Date.now() - last.at > RESULT_SECONDS * 1000) return null;
  return battle.matches.find((m) => m.id === last.matchId && m.winner) ?? null;
}

type SideProps = { fighter: Fighter; face: string | null; mult: number | null; lead: boolean; right?: boolean; result?: 'won' | 'lost' };

/** One player of the match: the picture of the slot they play, and their Kick picture beside their name. */
function Side({ fighter, face, mult, lead, right, result }: SideProps) {
  return (
    <div className="ov-side" data-right={right || undefined} data-lead={lead || undefined} data-lost={result === 'lost' || undefined}>
      <SlotArt name={fighter.slot || fighter.name} src={fighter.image} />
      <div className="ov-side-text">
        <b data-long={longName(fighter.name)}>
          <Who name={fighter.name} src={face} eager />
        </b>
        <span>{fighter.slot || 'Slot to be picked'}</span>
      </div>
      {/* Keyed on the figure, so a multiplier pops once when it is entered. */}
      <span key={`${mult ?? 'none'}:${result ?? ''}`} className={mult === null ? 'ov-side-mult' : 'ov-side-mult ov-pop'} data-none={mult === null || undefined}>
        {mult === null ? 'Bonus to come' : result === 'won' ? `Wins with ${formatMult(mult)}` : formatMult(mult)}
      </span>
    </div>
  );
}

/**
 * /overlay/battle: the match on now as a versus card, which shows a match's
 * result for a few seconds once it is decided and then moves to the next one
 * (the one a roll chose, else the next in the bracket); the champion for a few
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
    battles.find((b) => b.status === 'live' && (currentMatch(b.matches, b.upNext) || justDecided(b))) ??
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
  const match = justDecided(battle) ?? currentMatch(battle.matches, battle.upNext);
  // The players' Kick profile pictures: the whole bracket's for the wide view, else the ones on the card.
  const faces = await facesFor(
    wide ? battle.matches.flatMap((m) => [m.player1.name, m.player2.name]) : [champion?.name, match?.player1.name, match?.player2.name],
    battle.entrants,
  );

  if (wide && (champion || match)) {
    const start = bracketStart(battle.matches);
    if (start !== null)
      return (
        <Frame name="bracket" size={size} center>
          <BattleBracket battle={battle} start={start} faces={faces} />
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
            <b className="ov-champ-name" data-long={longName(champion.name)}>
              <Who name={champion.name} src={faceOf(faces, champion.name)} eager />
            </b>
            <span className="ov-sub">
              {champion.slot ? (
                <>
                  Won it on <SlotArt name={champion.slot} src={champion.image} className="ov-art--inline" /> {champion.slot}
                </>
              ) : (
                `Winner of ${battle.name}`
              )}
            </span>
          </div>
        </section>
      </>,
    );

  // Live, but nobody is paired to play yet: nothing to show.
  if (!match) return null;

  // Both in: the higher multiplier leads, and a tie goes to the first drawn.
  const lead = match.mult1 !== null && match.mult2 !== null ? (match.mult1 >= match.mult2 ? 1 : 2) : 0;
  const result = (side: 'p1' | 'p2') => (match.winner ? (match.winner === side ? 'won' : 'lost') : undefined);

  return card(
    <>
      <Head title={title}>
        {battle.prize && <Chip>Prize: {battle.prize}</Chip>}
        <Chip tone="live">{roundLabel(match.round, rounds)}</Chip>
      </Head>
      <section key={match.id} className="ov-versus ov-in">
        <Side fighter={match.player1} face={faceOf(faces, match.player1.name)} mult={match.mult1} lead={lead === 1} result={result('p1')} />
        <span className="ov-vs" aria-hidden>
          vs
        </span>
        <Side fighter={match.player2} face={faceOf(faces, match.player2.name)} mult={match.mult2} lead={lead === 2} result={result('p2')} right />
      </section>
    </>,
  );
}
