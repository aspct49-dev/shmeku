import type { Metadata } from 'next';
import type { CSSProperties } from 'react';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { HOLD, readNumber, sizeOf, stillFresh, type Query } from '@/components/overlay/catalog';
import { Chip, Frame, Head, SayInChat, longName, u } from '@/components/overlay/frame';
import { SlotArt } from '@/components/overlay/SlotArt';
import { BINGO_SIZE, findLine, nextSquare, paidCount, squareMissed, squareMultiplier, squareWaiting } from '@/lib/bingo';
import { formatMult } from '@/lib/bracket';
import { faceOf } from '@/lib/faces';
import { allBingos } from '@/server/bingo';
import { facesFor } from '@/server/faces';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Slot Bingo Overlay' };

/** The board in design pixels: three squares each way. The line is drawn from the same numbers. */
const SQUARE = { w: 226, h: 196, gap: 13 };
const BOARD = { w: SQUARE.w * 3 + SQUARE.gap * 2, h: SQUARE.h * 3 + SQUARE.gap * 2 };
const centre = (index: number) => ({
  x: (index % 3) * (SQUARE.w + SQUARE.gap) + SQUARE.w / 2,
  y: Math.floor(index / 3) * (SQUARE.h + SQUARE.gap) + SQUARE.h / 2,
});

const corner = (index: number) => ({ x: (index % 3) * (SQUARE.w + SQUARE.gap), y: Math.floor(index / 3) * (SQUARE.h + SQUARE.gap) });

/**
 * How long after a roll the widget still plays it out. The page is fetched
 * every four seconds, so a roll is first seen up to four seconds old.
 */
const ROLL_SHOWN_MS = 12_000;
/** The gold frame rests on the chosen square this long before the square's own red frame takes over. */
const ROLL_REST_MS = 900;

/**
 * The squares the rolling frame visits, ending on the one the roll chose, and
 * when it reaches each, in milliseconds from the start. It goes round the
 * squares still to be played in board order, quick at first and slowing to a
 * stop. Chance has already chosen by then, on the server: this only shows it.
 * The path is worked out from the roll's own time, so every fetch of the page
 * draws the same one and a refresh does not start the animation again.
 */
function rollPath(waiting: number[], chosen: number, rolledAt: number): { index: number; at: number }[] {
  const n = waiting.length;
  const start = rolledAt % n;
  const hops = Math.ceil(8 / n) * n + ((waiting.indexOf(chosen) - start + n) % n);
  const path: { index: number; at: number }[] = [];
  let at = 0;
  for (let i = 0; i <= hops; i++) {
    path.push({ index: waiting[(start + i) % n], at });
    at += 80 + 320 * (i / hops) ** 2;
  }
  return path;
}

function listed(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * /overlay/bingo: the 3×3 board while a bingo is being played, with the chat
 * command to enter; before the board is drawn, how to enter; and the finished
 * board for a few minutes afterwards (?hold=minutes, 10 unless said).
 */
export default async function BingoOverlay({ searchParams }: { searchParams: Promise<Query> }) {
  const [q, bingos] = await Promise.all([searchParams, allBingos()]);
  const hold = readNumber(q, HOLD);
  const bingo =
    bingos.find((b) => b.status === 'live') ??
    bingos.find((b) => b.status === 'open') ??
    bingos.find((b) => b.status === 'complete' && stillFresh(b.completedAt, hold)) ??
    null;
  if (!bingo) return null;

  const size = sizeOf('bingo', q);
  const title = `#${bingo.number} ${bingo.name}`;
  const target = `${formatMult(bingo.target)} pays a square`;
  const enter = <SayInChat command="!bingo" then="and a slot" />;

  // Taking entries, no board yet (or a finished one that never had a board).
  if (bingo.squares.length < BINGO_SIZE) {
    if (bingo.status !== 'open') return null;
    return (
      <Frame name="bingo" size={size}>
        <Head title={title}>{enter}</Head>
        <section className="ov-card ov-in">
          <Art name="chest-shut" className="ov-card-pic" eager />
          <div className="ov-card-text" data-wrap>
            <span className="ov-label">
              <i className="ov-dot" aria-hidden />
              Entries are open
            </span>
            <b className="ov-title">
              {bingo.entered} entered for {BINGO_SIZE} squares
            </b>
            <span className="ov-sub">
              A bonus of <b>{formatMult(bingo.target)}</b> or more pays its square, and three paid in a line is bingo
            </span>
          </div>
        </section>
      </Frame>
    );
  }

  // Each holder's Kick profile picture, beside their name. The square's picture stays the slot's.
  const faces = await facesFor(bingo.squares.map((s) => s.player));
  const done = bingo.status === 'complete';
  const line = bingo.line ?? findLine(bingo.squares);
  const paid = paidCount(bingo.squares);
  const next = done || line ? null : nextSquare(bingo.squares, bingo.upNext);
  const winners = line ? line.map((i) => bingo.squares.find((s) => s.index === i)?.player?.name).filter((n): n is string => Boolean(n)) : [];

  // A roll chose the next square: say so on it, and for a few seconds after the roll, play it out.
  const rolled = next !== null && bingo.upNext === next.index;
  const waiting = bingo.squares.filter(squareWaiting).map((s) => s.index).sort((a, b) => a - b);
  const rolledAt = bingo.rolledAt ?? 0;
  let roll: { name: string; frames: string; land: number; total: number } | null = null;
  if (rolled && next && waiting.length > 1 && Date.now() - rolledAt < ROLL_SHOWN_MS) {
    const path = rollPath(waiting, next.index, rolledAt);
    const land = Math.round(path[path.length - 1].at);
    const total = land + ROLL_REST_MS;
    const at = (index: number) => `transform:translate(${u(corner(index).x)},${u(corner(index).y)})`;
    roll = {
      name: `ovg-roll-${rolledAt}`,
      frames: `${path.map((p) => `${((p.at / total) * 100).toFixed(2)}%{opacity:1;${at(p.index)}}`).join('')}100%{opacity:0;${at(next.index)}}`,
      land,
      total,
    };
  }

  // The stroke runs a little past the centres of its first and last square.
  let stroke: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (line && line.length > 1) {
    const a = centre(line[0]);
    const b = centre(line[line.length - 1]);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const over = { x: ((b.x - a.x) / length) * 56, y: ((b.y - a.y) / length) * 56 };
    stroke = { x1: a.x - over.x, y1: a.y - over.y, x2: b.x + over.x, y2: b.y + over.y };
  }

  return (
    <Frame name="bingo" size={size}>
      <Head title={title}>{line ? <Chip tone="live">Bingo</Chip> : <Chip>{target}</Chip>}</Head>

      <ol
        className="ovg-board"
        data-rolling={roll ? '' : undefined}
        style={{
          width: u(BOARD.w),
          gridTemplateColumns: `repeat(3, ${u(SQUARE.w)})`,
          gridAutoRows: u(SQUARE.h),
          gap: u(SQUARE.gap),
          ...(roll && ({ '--land': `${roll.land}ms` } as CSSProperties)),
        }}
      >
        {[...bingo.squares]
          .sort((a, b) => a.index - b.index)
          .map((s) => {
            const x = squareMultiplier(s);
            const who = s.player;
            return (
              // Keyed on the holder, so a square handed to someone new arrives afresh.
              <li
                key={`${s.index}:${who ? `${who.name}:${who.at}` : ''}`}
                className="ovg-sq ov-in"
                data-paid={s.paid || undefined}
                data-next={s.index === next?.index || undefined}
                data-line={line?.includes(s.index) || undefined}
                data-empty={!who || undefined}
              >
                <div className="ovg-art">
                  {who && <SlotArt name={who.slot} src={who.image} />}
                  {s.index === next?.index && <span className="ovg-tag">{rolled ? 'The Roll’s Pick' : 'Up Next'}</span>}
                  {squareMissed(s) && (
                    <span className="ovg-tag" data-tone="missed">
                      Missed
                    </span>
                  )}
                  {x !== null && <span className="ovg-x">{formatMult(x)}</span>}
                  {s.paid && <span className="ovg-paid">Paid</span>}
                </div>
                <div className="ovg-who">
                  <b data-long={who ? longName(who.name) : undefined}>{who ? <Who name={who.name} src={faceOf(faces, who.name)} eager /> : 'Open square'}</b>
                  <i>{who ? who.slot : 'Waiting for a player'}</i>
                </div>
              </li>
            );
          })}
        {roll && (
          // Keyed on the roll, so rolling again starts the frame off afresh.
          <li key={roll.name} aria-hidden style={{ display: 'contents' }}>
            <style>{`@keyframes ${roll.name}{${roll.frames}}`}</style>
            <span className="ovg-roll" style={{ width: u(SQUARE.w), height: u(SQUARE.h), animation: `${roll.name} ${roll.total}ms step-end both` }} />
          </li>
        )}
        {stroke && (
          <li aria-hidden style={{ display: 'contents' }}>
            <svg className="ovg-line" viewBox={`0 0 ${BOARD.w} ${BOARD.h}`}>
              <line {...stroke} pathLength={1} />
              <line {...stroke} pathLength={1} />
            </svg>
          </li>
        )}
      </ol>

      <footer className="ovg-foot">
        <b>
          {paid} of {BINGO_SIZE} paid
        </b>
        {line ? <span>{winners.length ? `Bingo for ${listed(winners)}` : 'Bingo'}</span> : done ? <span>Finished without a line</span> : enter}
      </footer>
    </Frame>
  );
}
