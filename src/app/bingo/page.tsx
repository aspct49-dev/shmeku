import type { Metadata } from 'next';
import Link from 'next/link';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { BingoEntryForm } from '@/components/BingoEntry';
import { SlotThumb } from '@/components/SlotPicker';
import { LiveRefresh } from '@/components/StreamActions';
import { PageScene } from '@/components/PageScene';
import { BINGO_LINES, BINGO_SIZE, nextSquare, paidCount, sameViewer, squareMissed, squareMultiplier, type Bingo, type BingoEntry, type BingoSquare } from '@/lib/bingo';
import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatCount } from '@/lib/format';
import { SITE, SOCIALS } from '@/lib/site';
import { getSession } from '@/server/auth';
import { allBingos } from '@/server/bingo';
import { facesFor } from '@/server/faces';

import '../features.css';
import '../stream.css';
import '../bingo.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Slot Bingo',
  description: `Slot bingo on ${SITE.name}'s stream: enter with a slot, get drawn onto the board, and make three paid squares in a row.`,
};

const POOL_SHOWN = 60;
const STATUS_WORDS = { open: 'Entries open', live: 'Live', complete: 'Finished' } as const;
/** BINGO_LINES in its own order: three rows, three columns, two diagonals. */
const LINE_KEYS = ['r0', 'r1', 'r2', 'c0', 'c1', 'c2', 'd0', 'd1'];

const berries = (n: number) => `${formatCount(n)} Berries`;
const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const lineKey = (line: number[] | null) => (line ? LINE_KEYS[BINGO_LINES.findIndex((l) => l.join() === line.join())] : undefined);

type Mine = (entry: BingoEntry) => boolean;

function Square({ bingo, square: s, isNext, mine, faces }: { bingo: Bingo; square: BingoSquare; isNext: boolean; mine: Mine; faces: Faces }) {
  // Next because a roll chose it, not because it is the next in order.
  const rolled = isNext && bingo.upNext === s.index;
  const holder = s.player;
  const onLine = bingo.line?.includes(s.index) ?? false;
  const missed = squareMissed(s);
  const state = !holder ? 'empty' : s.paid ? 'paid' : missed ? 'missed' : isNext ? 'next' : 'waiting';
  const x = squareMultiplier(s);

  if (!holder)
    return (
      <li className="bingo-sq" data-state="empty">
        <span className="bingo-sq-n">{s.index + 1}</span>
        <span className="bingo-sq-blank" aria-hidden>
          ?
        </span>
        {bingo.status === 'open' ? 'Drawn on stream' : bingo.status === 'live' ? 'Open square' : 'Nobody here'}
      </li>
    );

  return (
    <li className="bingo-sq" data-state={state} data-line={onLine || undefined}>
      <span className="bingo-sq-n">{s.index + 1}</span>
      <span className="bingo-sq-art">
        <SlotThumb name={holder.slot} src={holder.image} />
        {s.paid && <span className="bingo-stamp">{onLine ? 'Bingo' : 'Paid'}</span>}
      </span>
      <b className="bingo-sq-name">
        <Who name={holder.name} src={faceOf(faces, holder.name)} />
      </b>
      <span className="bingo-sq-slot">{holder.slot}</span>
      <span className="bingo-sq-foot">
        {s.paid || missed ? (
          <span className="bingo-sq-x">{formatMult(x)}</span>
        ) : isNext ? (
          <span className="tagchip" data-tone="now">
            {rolled ? 'The roll’s pick' : 'Up next'}
          </span>
        ) : null}
        {missed && 'Missed'}
        {mine(holder) && (
          <span className="tagchip" data-tone={s.paid ? undefined : 'gold'}>
            Yours
          </span>
        )}
      </span>
    </li>
  );
}

function BingoView({ bingo, mine, signedIn, faces }: { bingo: Bingo; mine: Mine; signedIn: boolean; faces: Faces }) {
  const drawn = bingo.squares.length > 0;
  // Before the draw the board is nine blanks, so it is there to look forward to.
  const squares = drawn ? bingo.squares : Array.from({ length: BINGO_SIZE }, (_, index): BingoSquare => ({ index, player: null, bet: null, payout: null, paid: false, replaced: [] }));
  const next = bingo.status === 'live' ? nextSquare(bingo.squares, bingo.upNext) : null;
  const paid = paidCount(bingo.squares);
  const winners = (bingo.line ?? []).map((i) => bingo.squares[i]?.player?.name ?? '').filter(Boolean);
  const waiting = bingo.pool.find(mine) ?? null;
  const holding = bingo.squares.find((s) => s.player && mine(s.player))?.player ?? null;
  const lineWins = bingo.linePrize
    ? bingo.lineBerries > 0
      ? `${bingo.linePrize}, plus ${berries(bingo.lineBerries)}`
      : bingo.linePrize
    : bingo.lineBerries > 0
      ? `${berries(bingo.lineBerries)} each`
      : 'The glory';
  const squareWins = bingo.squarePrize
    ? bingo.squareBerries > 0
      ? `${bingo.squarePrize}, plus ${berries(bingo.squareBerries)}`
      : bingo.squarePrize
    : bingo.squareBerries > 0
      ? berries(bingo.squareBerries)
      : null;

  return (
    <>
      <div className="event-head">
        <h2>
          #{bingo.number} {bingo.name}
        </h2>
        <span className="tag" data-live={bingo.status !== 'complete' || undefined}>
          {bingo.line ? 'Bingo' : STATUS_WORDS[bingo.status]}
        </span>
      </div>

      <dl className="facts">
        <div data-tone="gold">
          <dt>Three in a Row Wins</dt>
          <dd>{lineWins}</dd>
        </div>
        {squareWins && (
          <div>
            <dt>A Paid Square Wins</dt>
            <dd>{squareWins}</dd>
          </div>
        )}
        <div>
          <dt>A Bonus Needs</dt>
          <dd>{formatMult(bingo.target)} or more</dd>
        </div>
      </dl>

      {bingo.status === 'complete' &&
        (winners.length > 0 ? (
          <p className="bingo-call">
            <b>Bingo!</b>
            {listed(winners)} completed the line
            {bingo.linePrize && <> and win {bingo.linePrize}</>}
            {bingo.lineBerries > 0 && (
              <>
                {bingo.linePrize ? ', plus ' : ' and win '}
                <Art name="coin" className="berry" />
                {berries(bingo.lineBerries)} each
              </>
            )}
            .
          </p>
        ) : (
          <p className="bingo-call" data-plain>
            This one ended without a line. {paid > 0 ? `${paid} ${paid === 1 ? 'square was' : 'squares were'} paid.` : 'No square was paid.'}
          </p>
        ))}

      <section className="bingo-frame" aria-label="The bingo board">
        <ol className="bingo-board" data-line={lineKey(bingo.line)}>
          {squares.map((s) => (
            <Square key={s.index} bingo={bingo} square={s} isNext={next?.index === s.index} mine={mine} faces={faces} />
          ))}
        </ol>
        {bingo.status !== 'complete' && (
          <div className="bingo-foot">
            <BingoEntryForm bingoId={bingo.id} mine={waiting?.slot ?? null} holding={holding?.slot ?? null} signedIn={signedIn} />
          </div>
        )}
      </section>

      {bingo.status !== 'complete' && bingo.pool.length > 0 && (
        <>
          <div className="list-head">
            <h3>Waiting for a Square</h3>
            <span>{formatCount(bingo.pool.length)} in the pool</span>
          </div>
          <ul className="entrants bingo-pool">
            {bingo.pool.slice(0, POOL_SHOWN).map((e) => (
              <li key={e.name.toLowerCase()} data-mine={mine(e) || undefined}>
                <SlotThumb name={e.slot} src={e.image} />
                <span>
                  <b>
                    <Who name={e.name} src={faceOf(faces, e.name)} />
                  </b>
                  <i>{e.slot}</i>
                </span>
              </li>
            ))}
          </ul>
          {bingo.pool.length > POOL_SHOWN && <p className="quiet bingo-more">And {formatCount(bingo.pool.length - POOL_SHOWN)} more waiting.</p>}
        </>
      )}
    </>
  );
}

export default async function BingoPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const [{ b: picked }, session, bingos] = await Promise.all([searchParams, getSession(), allBingos()]);
  // The bingo that is running leads, else the newest; a past one is a tab away.
  const current = bingos.find((x) => x.status !== 'complete') ?? bingos[0] ?? null;
  const bingo = bingos.find((x) => x.id === picked) ?? current;
  // An entry made with !bingo in chat carries the same Kick name.
  const me = session ? { userId: session.id, name: session.kick.username } : null;
  const mine: Mine = (entry) => me !== null && sameViewer(entry, me);
  const others = bingos.filter((x) => x.id !== bingo?.id).slice(0, 8);
  // Kick profile pictures for everyone on the board and the part of the pool that is listed.
  const faces = bingo ? await facesFor([...bingo.squares.map((s) => s.player), ...bingo.pool.slice(0, POOL_SHOWN)]) : {};

  return (
    <div className="wrap page" data-skin="bingo">
      <PageScene name="bingo" />
      {bingo && bingo.status !== 'complete' && <LiveRefresh seconds={8} />}

      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Slot Bingo</h1>
          <p className="page-lede">
            Type <b>!bingo</b> and a slot in chat to enter. Nine players are drawn onto the board, every square gets one bonus, and three paid
            squares in a row wins.
          </p>
        </div>
      </header>

      {!bingo ? (
        <p className="empty-sheet">
          <b>No Bingo Right Now</b>
          Boards are drawn live on stream
          {SOCIALS.kick && (
            <>
              {' '}
              at{' '}
              <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
                {SOCIALS.kick.replace('https://', '')}
              </a>
            </>
          )}
          . The next one shows here as soon as entries open.
        </p>
      ) : (
        <>
          <BingoView bingo={bingo} mine={mine} signedIn={Boolean(session)} faces={faces} />
        </>
      )}

      {bingo && others.length > 0 && (
        <nav className="more" aria-label="More bingos">
          <h3>More Bingos</h3>
          <div className="tabs">
            {others.map((x) => (
              <Link key={x.id} href={x.id === current?.id ? '/bingo' : `/bingo?b=${x.id}`}>
                {x.status !== 'complete' && <i className="live-dot" aria-hidden />}
                <span>
                  #{x.number} {x.name}
                </span>
              </Link>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
