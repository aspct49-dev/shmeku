import type { Metadata } from 'next';

import { BOARD_ROWS, readNumber, sizeOf, type Query } from '@/components/overlay/catalog';
import { Chip, Frame, Head } from '@/components/overlay/frame';
import { formatMoney, ordinal } from '@/lib/format';
import { BOARD, PRIZE_POOL, ROOBET } from '@/lib/site';
import { currentPeriod, getStandings } from '@/lib/standings';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Leaderboard Overlay' };

/**
 * /overlay/leaderboard: the top of this month's wager leaderboard, read the
 * way the Leaderboard page reads it (Roobet is asked at most once a minute,
 * however often the overlay refreshes). ?rows=N places, 7 unless said.
 */
export default async function LeaderboardOverlay({ searchParams }: { searchParams: Promise<Query> }) {
  const [q, standings] = await Promise.all([searchParams, getStandings(currentPeriod())]);
  const top = standings.entrants.slice(0, readNumber(q, BOARD_ROWS));
  // No wagers yet, or Roobet could not be reached: off the screen.
  if (top.length === 0) return null;

  return (
    <Frame name="leaderboard" size={sizeOf('leaderboard', q)}>
      <Head title={`${formatMoney(PRIZE_POOL)} Leaderboard`}>
        <Chip>{standings.source === 'sample' ? 'Sample data' : `Code ${ROOBET.code}`}</Chip>
      </Head>
      <ol className="ov-ranks">
        {top.map((e, i) => {
          const prize: number | undefined = BOARD.prizes[i];
          return (
            <li key={i} className="ov-rank" data-first={i === 0 || undefined}>
              <span className="ov-rank-n">{i + 1}</span>
              <span className="ov-rank-who">
                <b>{e.name}</b>
                <i>{prize === undefined ? 'Wagered this month' : `${ordinal(i + 1)} place pays ${formatMoney(prize)}`}</i>
              </span>
              <span className="ov-rank-sum">{formatMoney(e.wagered)}</span>
            </li>
          );
        })}
      </ol>
    </Frame>
  );
}
