import Link from 'next/link';
import type { ReactNode } from 'react';

import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatCount, formatMoney } from '@/lib/format';
import { SITE, SOCIALS } from '@/lib/site';
import { Art } from '../art';
import { Who } from '../Avatar';
import { KickIcon } from '../icons';
import { SlotThumb } from '../SlotPicker';
import type { Pulse } from './pulse';

/**
 * The lookout's board: what is on stream this minute, read from the hunt, the
 * battle, the bingo and the slot calls. A berth that has something on is a lit
 * sheet of parchment; one that does not is dark, and shows how its last one
 * ended instead, so the board is never blank between streams.
 */

const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });
const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;

type Tone = 'live' | 'open' | 'off';

function Berth({
  href,
  kind,
  tone,
  flag,
  pic,
  main,
  sub,
  foot,
}: {
  href: string;
  kind: string;
  tone: Tone;
  flag: string;
  pic?: ReactNode;
  main: ReactNode;
  sub: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <li>
      <Link className="hm-berth" href={href} data-tone={tone}>
        <span className="hm-berth-top">
          <b>{kind}</b>
          <span className="hm-flag" data-tone={tone}>
            {flag}
          </span>
        </span>
        {pic && (
          <span className="hm-berth-pic" aria-hidden>
            {pic}
          </span>
        )}
        <span className="hm-berth-main">{main}</span>
        <span className="hm-berth-sub">{sub}</span>
        {foot && <span className="hm-berth-foot">{foot}</span>}
      </Link>
    </li>
  );
}

/** What to type in chat, drawn as a line of chat. */
export function Command({ children }: { children: string }) {
  return (
    <span className="hm-cmd">
      <span className="hm-sr">In chat: </span>
      {children}
    </span>
  );
}

/** A bingo board with nothing on it yet. */
const EmptyBoard = () => (
  <span className="hm-grid">
    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
      <i key={i} />
    ))}
  </span>
);

function HuntBerth({ pulse }: { pulse: Pulse }) {
  const on = pulse.hunt;
  if (on) {
    const { hunt, stats } = on;
    const opening = hunt.status === 'opening';
    const now = stats.current >= 0 ? hunt.bonuses[stats.current] : null;
    return (
      <Berth
        href="/bonus-hunts"
        kind="Bonus Hunt"
        tone={opening ? 'live' : 'open'}
        flag={opening ? 'Opening now' : 'Collecting'}
        pic={
          <>
            <Art name={opening ? 'chest-open' : 'chest-shut'} className="hm-berth-chest" />
            <span className="hm-meter" data-empty={stats.count === 0 || undefined}>
              <i style={{ width: `${stats.count ? (stats.opened / stats.count) * 100 : 0}%` }} />
            </span>
          </>
        }
        main={opening ? `${stats.opened} of ${stats.count} opened` : stats.count ? `${plural(stats.count, 'bonus', 'bonuses')} bought` : 'Buying bonuses'}
        sub={
          opening
            ? `${money(stats.totalWon)} won so far${now ? `, ${now.game} is next` : ''}`
            : hunt.guessing
              ? `${plural(hunt.guesses.length, 'guess', 'guesses')} at the final balance`
              : `#${hunt.number} ${hunt.name}`
        }
        foot={!opening && hunt.guessing ? <Command>!guess 1250</Command> : `#${hunt.number} ${hunt.name}`}
      />
    );
  }

  const last = pulse.lastHunt;
  return (
    <Berth
      href="/bonus-hunts"
      kind="Bonus Hunt"
      tone="off"
      flag={last ? 'Last hunt' : 'None yet'}
      pic={<Art name="chest-shut" className="hm-berth-chest" />}
      main={last ? money(last.stats.totalWon) : 'No hunt on record'}
      sub={
        last
          ? `#${last.hunt.number} ${last.hunt.name} finished ${last.stats.profit >= 0 ? 'up' : 'down'} ${money(Math.abs(last.stats.profit))}`
          : 'Hunts are opened live, bonus by bonus. The first one lands here.'
      }
    />
  );
}

function BattleBerth({ pulse, faces }: { pulse: Pulse; faces: Faces }) {
  const on = pulse.battle;
  if (on?.battle.status === 'open') {
    const { battle } = on;
    return (
      <Berth
        href="/battles"
        kind="Slot Battle"
        tone="open"
        flag="Entries open"
        pic={<Art name="emblem" className="hm-berth-mark" />}
        main={`${formatCount(battle.entrants.length)} in for ${battle.size} places`}
        sub={battle.prize ? `${battle.name}, playing for ${battle.prize}` : battle.name}
        foot={<Command>!join sweet bonanza</Command>}
      />
    );
  }
  if (on) {
    const { battle, match, round, decided } = on;
    return (
      <Berth
        href="/battles"
        kind="Slot Battle"
        tone="live"
        flag={round ?? 'Bracket is up'}
        pic={
          match ? (
            <span className="hm-versus">
              <SlotThumb name={match.player1.slot || match.player1.name} src={match.player1.image} />
              <i>vs</i>
              <SlotThumb name={match.player2.slot || match.player2.name} src={match.player2.image} />
            </span>
          ) : (
            <Art name="emblem" className="hm-berth-mark" />
          )
        }
        main={
          match ? (
            <>
              <Who name={match.player1.name} src={faceOf(faces, match.player1.name)} /> against <Who name={match.player2.name} src={faceOf(faces, match.player2.name)} />
            </>
          ) : (
            battle.name
          )
        }
        sub={`${decided} of ${battle.matches.length} matches decided`}
        foot={match && (match.mult1 !== null || match.mult2 !== null) ? `${formatMult(match.mult1)} to ${formatMult(match.mult2)} so far` : battle.name}
      />
    );
  }

  const last = pulse.lastBattle;
  return (
    <Berth
      href="/battles"
      kind="Slot Battle"
      tone="off"
      flag={last ? 'Last champion' : 'None yet'}
      pic={<Art name="emblem" className="hm-berth-mark" />}
      main={last?.champion ? <Who name={last.champion.name} src={faceOf(faces, last.champion.name)} /> : 'No champion yet'}
      sub={
        last
          ? `Won ${last.battle.name}${last.champion?.slot ? ` on ${last.champion.slot}` : ''}`
          : 'Brackets are drawn live from chat. The first winner lands here.'
      }
    />
  );
}

function BingoBerth({ pulse, faces }: { pulse: Pulse; faces: Faces }) {
  const on = pulse.bingo;
  if (on?.bingo.status === 'open') {
    const { bingo } = on;
    return (
      <Berth
        href="/bingo"
        kind="Slot Bingo"
        tone="open"
        flag="Entries open"
        pic={<EmptyBoard />}
        main={`${formatCount(bingo.pool.length)} in the pool`}
        sub={`${bingo.name}: nine are drawn onto the board`}
        foot={<Command>!bingo sweet bonanza</Command>}
      />
    );
  }
  if (on) {
    const { bingo, paid } = on;
    const squares = [...bingo.squares].sort((a, b) => a.index - b.index);
    return (
      <Berth
        href="/bingo"
        kind="Slot Bingo"
        tone="live"
        flag="Board is live"
        pic={
          <span className="hm-grid">
            {squares.map((s) => (
              <i key={s.index} data-paid={s.paid || undefined} data-line={bingo.line?.includes(s.index) || undefined} />
            ))}
          </span>
        }
        main={`${paid} of ${squares.length} paid`}
        sub={`A square is paid at ${formatMult(bingo.target)}`}
        foot={bingo.name}
      />
    );
  }

  const last = pulse.lastBingo;
  const line = last?.line?.map((i) => last.squares.find((s) => s.index === i)?.player?.name).filter((n): n is string => Boolean(n)) ?? [];
  return (
    <Berth
      href="/bingo"
      kind="Slot Bingo"
      tone="off"
      flag={last ? 'Last bingo' : 'None yet'}
      pic={
        last ? (
          <span className="hm-grid">
            {[...last.squares]
              .sort((a, b) => a.index - b.index)
              .map((s) => (
                <i key={s.index} data-paid={s.paid || undefined} data-line={last.line?.includes(s.index) || undefined} />
              ))}
          </span>
        ) : (
          <EmptyBoard />
        )
      }
      main={
        last
          ? line.length
            ? line.map((name, i) => (
                <span key={name} className="hm-berth-who">
                  <Who name={name} src={faceOf(faces, name)} />
                  {i < line.length - 1 && ', '}
                </span>
              ))
            : last.name
          : 'No board on record'
      }
      sub={
        last
          ? line.length
            ? `Held the winning line in ${last.name}`
            : `Finished with ${plural(last.squares.filter((s) => s.paid).length, 'paid square')} and no line`
          : 'Nine slots, three in a line. The first board lands here.'
      }
    />
  );
}

function CallsBerth({ pulse, faces }: { pulse: Pulse; faces: Faces }) {
  const { open, playing, waiting, last } = pulse.calls;
  if (playing) {
    return (
      <Berth
        href="/calls"
        kind="Slot Calls"
        tone="live"
        flag="Playing now"
        pic={<SlotThumb name={playing.slot} src={playing.image} />}
        main={playing.slot}
        sub={
          <>
            Called by <Who name={playing.name} src={faceOf(faces, playing.name)} />
          </>
        }
        foot={open ? <Command>!call sweet bonanza</Command> : `${formatCount(waiting)} waiting, calls closed`}
      />
    );
  }
  if (open) {
    return (
      <Berth
        href="/calls"
        kind="Slot Calls"
        tone="open"
        flag="Calls are open"
        pic={<Art name="hat" className="hm-berth-hat" />}
        main={waiting ? `${formatCount(waiting)} waiting` : 'The queue is empty'}
        sub={waiting ? 'Played in the order they came in' : 'Yours could be played first'}
        foot={<Command>!call sweet bonanza</Command>}
      />
    );
  }

  const paid = last && last.win !== null ? `paid ${money(last.win)}${last.bet ? ` (${formatMult(last.win / last.bet)})` : ''}` : 'was played';
  return (
    <Berth
      href="/calls"
      kind="Slot Calls"
      tone="off"
      flag={last ? 'Last call' : 'None yet'}
      pic={last ? <SlotThumb name={last.slot} src={last.image} /> : <Art name="hat" className="hm-berth-hat" />}
      main={last ? last.slot : 'No call on record'}
      sub={
        last ? (
          <>
            <Who name={last.name} src={faceOf(faces, last.name)} />
            &apos;s call {paid}
          </>
        ) : (
          'Chat picks the next slot. The first call lands here.'
        )
      }
    />
  );
}

/** What Kick last said about the stream. `known` is false until it has answered. */
export type StreamState = { live: boolean; known: boolean };

export function OnStream({ pulse, stream, faces }: { pulse: Pulse; stream: StreamState; faces: Faces }) {
  const on = pulse.anyLive;
  // Something can be open with the stream off: a hunt taking guesses overnight, say.
  const title = on ? (stream.known && !stream.live ? 'Open Right Now' : 'On Stream Now') : stream.live ? 'Live on Kick Now' : 'Between Streams';
  const watch = SOCIALS.kick && (
    <a className="btn btn-small btn-kick" href={SOCIALS.kick} target="_blank" rel="noreferrer">
      <KickIcon />
      Watch {SITE.name}
    </a>
  );

  return (
    <section className="wrap hm-now" aria-labelledby="hm-now-title">
      <div className="hm-now-panel" data-live={on || stream.live || undefined}>
        <h2 className="hm-now-tab" id="hm-now-title">
          {(on || stream.live) && <i className="hm-dot" aria-hidden />}
          {title}
        </h2>

        {!on && (
          <p className="hm-now-idle">
            <span>
              {stream.live
                ? `${SITE.name} is live. Nothing is running on the site yet: a hunt, a battle, a bingo board or the slot calls show here the moment they start.`
                : `Nothing is live right now. Catch the next stream${SOCIALS.kick ? ' on Kick' : ''}, and this board fills in as it happens. Until then, here is how the last ones ended.`}
            </span>
            {watch}
          </p>
        )}

        <ul className="hm-berths">
          <HuntBerth pulse={pulse} />
          <BattleBerth pulse={pulse} faces={faces} />
          <BingoBerth pulse={pulse} faces={faces} />
          <CallsBerth pulse={pulse} faces={faces} />
        </ul>

        {on && stream.live && <p className="hm-now-watch">{watch}</p>}
      </div>
    </section>
  );
}
