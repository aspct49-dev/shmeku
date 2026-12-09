import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { HOLD, HUNT_LIST, HUNT_ROWS, flagIn, readNumber, sizeOf, stillFresh, type Query } from '@/components/overlay/catalog';
import { Chip, Frame, Head } from '@/components/overlay/frame';
import { SlotArt } from '@/components/overlay/SlotArt';
import { formatMult } from '@/lib/bracket';
import { formatCount, formatMoney } from '@/lib/format';
import { bonusMultiplier, huntStats } from '@/lib/hunt';
import { facesFor } from '@/server/faces';
import { allHunts } from '@/server/hunts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Bonus Hunt Overlay' };

const money = (n: number) => formatMoney(n, { cents: true });
const STAGE = { collecting: 'Collecting', opening: 'Opening', finished: 'Finished' } as const;

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'gold' | 'up' | 'down' }) {
  return (
    <div className="ov-tile" data-tone={tone}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/**
 * /overlay/hunt: the hunt in progress, and its result for a few minutes after
 * it is finished (?hold=minutes, 10 unless said). ?list=1 adds the bonuses as
 * a list that follows the one being opened; ?rows=N is how many are in view.
 */
export default async function HuntOverlay({ searchParams }: { searchParams: Promise<Query> }) {
  const [q, hunts] = await Promise.all([searchParams, allHunts()]);
  const hold = readNumber(q, HOLD);
  const hunt = hunts.find((h) => h.status !== 'finished') ?? hunts.find((h) => stillFresh(h.finishedAt, hold)) ?? null;
  if (!hunt) return null;

  const s = huntStats(hunt);
  const current = s.current >= 0 ? hunt.bonuses[s.current] : null;
  const finished = hunt.status === 'finished';
  const up = s.profit >= 0;
  const bonuses = `${s.count} ${s.count === 1 ? 'bonus' : 'bonuses'}`;
  // The winning guesser's Kick profile picture, beside their name.
  const winner = finished ? hunt.winner : null;
  const face = winner ? ((await facesFor([winner], hunt.guesses))[winner.name.trim().toLowerCase()] ?? null) : null;

  // What the parchment says when no bonus is being opened.
  let moment: { art: 'chest-shut' | 'chest-open'; label: string; title: string; sub: ReactNode };
  if (finished) {
    moment = {
      art: 'chest-open',
      label: 'Hunt finished',
      title: `${money(s.totalWon)} final balance`,
      sub: (
        <>
          {s.totalX !== null ? `${formatMult(s.totalX)} overall` : `From ${bonuses}`}
          {winner && (
            <>
              . Closest guess:{' '}
              <b>
                <Who name={winner.name} src={face} eager />
              </b>
            </>
          )}
        </>
      ),
    };
  } else if (hunt.status === 'opening') {
    moment = { art: 'chest-open', label: 'Every bonus is opened', title: `${money(s.totalWon)} won`, sub: `From ${bonuses}` };
  } else {
    moment = {
      art: 'chest-shut',
      label: 'Collecting bonuses',
      title: `${bonuses} so far`,
      sub: hunt.guessing ? (
        <>
          Type <b>!guess</b> and the final balance{hunt.guessPrize > 0 && `: closest wins ${formatCount(hunt.guessPrize)} Berries`}
        </>
      ) : (
        `${money(s.totalBet)} in bets`
      ),
    };
  }

  // The list keeps the bonus being opened one row from its top; while collecting it shows the newest.
  const rows = Math.min(readNumber(q, HUNT_ROWS), s.count);
  const focus = current ? s.current : finished ? 0 : s.count - 1;
  const skip = Math.max(0, Math.min(focus - 1, s.count - rows));

  return (
    <Frame name="hunt" size={sizeOf('hunt', q)}>
      <Head title={`#${hunt.number} ${hunt.name}`}>
        <Chip tone={hunt.status === 'opening' ? 'live' : undefined}>{STAGE[hunt.status]}</Chip>
      </Head>

      <dl className="ov-stats">
        <Tile label="Start Cost" value={money(hunt.startBalance)} />
        <Tile label="Winnings" value={money(s.totalWon)} tone="gold" />
        <Tile label="Opened" value={`${s.opened} of ${s.count}`} />
        {finished ? (
          <Tile label={up ? 'Profit' : 'Loss'} value={money(Math.abs(s.profit))} tone={up ? 'up' : 'down'} />
        ) : s.opened && s.profit >= 0 ? (
          // Already past the start cost: say so rather than "0x".
          <Tile label="Break-Even" value="Reached" tone="up" />
        ) : (
          <Tile label={s.opened ? 'Needed to Break Even' : 'Break-Even'} value={formatMult(s.opened ? s.liveBreakEven : s.breakEven)} />
        )}
      </dl>

      {current ? (
        <section key={current.id} className="ov-card ov-in">
          <SlotArt name={current.game} src={current.image} />
          <div className="ov-card-text">
            <span className="ov-label">
              <i className="ov-dot" aria-hidden />
              Opening now, bonus {s.current + 1} of {s.count}
            </span>
            <b className="ov-title">{current.game}</b>
            <span className="ov-sub">
              <b>{money(current.bet)}</b> bet{current.badge && `, ${current.badge}`}
            </span>
          </div>
        </section>
      ) : (
        <section key={hunt.status} className="ov-card ov-in">
          <Art name={moment.art} className="ov-card-pic" eager />
          <div className="ov-card-text" data-wrap>
            <span className="ov-label">{moment.label}</span>
            <b className="ov-title">{moment.title}</b>
            <span className="ov-sub">{moment.sub}</span>
          </div>
        </section>
      )}

      {s.bestWin && (
        <p className="ov-strip ov-in">
          <span className="ov-strip-label">Best Win</span>
          <SlotArt name={s.bestWin.game} src={s.bestWin.image} />
          <b className="ov-strip-name">{s.bestWin.game}</b>
          <span className="ov-strip-value">{money(s.bestWin.payout ?? 0)}</span>
        </p>
      )}

      {flagIn(q, HUNT_LIST.key) && s.count > 0 && (
        <div className="ov-list" style={{ '--rows': rows, '--skip': skip } as CSSProperties}>
          <ol>
            {hunt.bonuses.map((b, i) => {
              const now = i === s.current;
              return (
                <li key={b.id} className="ov-bonus" data-now={now || undefined} data-waiting={(b.payout === null && !now) || undefined}>
                  <span className="ov-bonus-n">{i + 1}</span>
                  <SlotArt name={b.game} src={b.image} />
                  <span className="ov-bonus-name">{b.game}</span>
                  <span className="ov-bonus-pay">{now ? 'Opening now' : b.payout === null ? `${money(b.bet)} bet` : money(b.payout)}</span>
                  <span className="ov-bonus-x">{b.payout === null ? '' : formatMult(bonusMultiplier(b))}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Frame>
  );
}
