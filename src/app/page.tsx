import { Crew } from '@/components/Crew';
import { Berries } from '@/components/home/Berries';
import { Bounty } from '@/components/home/Bounty';
import { FameStrip } from '@/components/home/FameStrip';
import { OnStream } from '@/components/home/OnStream';
import { readPulse } from '@/components/home/pulse';
import { SeaChart } from '@/components/home/SeaChart';
import { HomeHero } from '@/components/HomeHero';
import { SocialCards } from '@/components/SocialCards';
import { LiveRefresh } from '@/components/StreamActions';
import { hallOfFame } from '@/lib/records';
import { seasonAt } from '@/lib/season';
import { currentPeriod, getStandings } from '@/lib/standings';
import type { SlotCalls } from '@/lib/types';
import { publicBattles } from '@/server/battles';
import { topEarners } from '@/server/berries';
import { allBingos } from '@/server/bingo';
import { allCalls } from '@/server/calls';
import { earnRules, earnSettings, type EarnSettings } from '@/server/earn';
import { facesFor, peopleIn } from '@/server/faces';
import { allHunts } from '@/server/hunts';
import { isLive, liveStatus } from '@/server/kick/chat';
import { visibleItems } from '@/server/shop';

import './stream.css';
import './home.css';

// The page shows what is on stream this minute, so it is rendered per visit
// and re-read every fifteen seconds while the tab is being looked at. (The
// one slow read, Roobet's standings, is cached for a minute where it is made.)
export const dynamic = 'force-dynamic';

const NO_CALLS: SlotCalls = { open: false, announce: true, calls: [] };

/** One table that cannot be read must not take the front page down with it. */
const safe = <T,>(what: string, reading: Promise<T>, fallback: T): Promise<T> =>
  reading.catch((err) => {
    console.error(`[home] could not read ${what}:`, err instanceof Error ? err.message : err);
    return fallback;
  });

export default async function HomePage() {
  const period = currentPeriod();
  const [hunts, battles, bingos, calls, earners, items, earn, standings] = await Promise.all([
    safe('the hunts', allHunts(), []),
    safe('the battles', publicBattles(), []),
    safe('the bingos', allBingos(), []),
    safe('the slot calls', allCalls(), NO_CALLS),
    safe('the top earners', topEarners(5), []),
    safe('the shop', visibleItems(), []),
    safe<EarnSettings | null>('the chat payout', earnSettings(), null),
    getStandings(period),
  ]);

  // Kick is asked whether the stream is live at most every two minutes, and
  // never on the visitor's time: this render uses the last answer and starts
  // the next question if it is due.
  void isLive();
  const kick = liveStatus();
  const stream = { live: kick.live, known: kick.checkedAt !== null && !kick.error };

  const pulse = readPulse({ hunts, battles, bingos, calls });
  const hall = hallOfFame({ hunts, battles, calls: calls.calls, bingos });
  const rules = earn ? earnRules(earn) : [];

  // Kick profile pictures for the names this page shows.
  const match = pulse.battle?.match;
  const faces = await facesFor(
    [
      ...earners.map((p) => p.name),
      match?.player1.name,
      match?.player2.name,
      pulse.lastBattle?.champion?.name,
      pulse.calls.playing,
      pulse.calls.last,
      ...(pulse.lastBingo?.line ?? []).map((i) => pulse.lastBingo?.squares.find((s) => s.index === i)?.player),
      hall.fighters[0]?.name,
      hall.guessers[0]?.name,
    ],
    peopleIn({ hunts, battles, bingos, calls: calls.calls }),
  );

  return (
    <>
      <LiveRefresh seconds={15} />
      <HomeHero season={seasonAt()} />
      <OnStream pulse={pulse} stream={stream} faces={faces} />
      <Bounty standings={standings} period={period} />
      <SeaChart pulse={pulse} items={items} />
      <Berries earners={earners} items={items} pulse={pulse} rules={rules} faces={faces} />
      <FameStrip hall={hall} faces={faces} />
      <Crew />
      <SocialCards />
    </>
  );
}
