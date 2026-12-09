import type { Metadata } from 'next';
import Link from 'next/link';

import { Who } from '@/components/Avatar';
import { Bracket } from '@/components/Bracket';
import { SlotThumb } from '@/components/SlotPicker';
import { BattleEntry, LiveRefresh } from '@/components/StreamActions';
import { PageScene } from '@/components/PageScene';
import { championOf, currentMatch, roundLabel, roundsIn } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { SITE, SOCIALS } from '@/lib/site';
import type { Battle } from '@/lib/types';
import { getSession } from '@/server/auth';
import { publicBattles } from '@/server/battles';
import { facesFor, peopleIn } from '@/server/faces';

import '../features.css';
import '../stream.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Slot Battles',
  description: `Head-to-head slot battles, played live on ${SITE.name}'s stream. The higher multiplier goes through to the next round.`,
};

const STATUS_WORDS = { draft: 'Draft', open: 'Entries open', live: 'Live', complete: 'Complete' } as const;

/** A battle whose bracket is up: what it pays, who is up next, the bracket. */
function BracketView({ battle, faces }: { battle: Battle; faces: Faces }) {
  const rounds = roundsIn(battle.matches);
  const champion = championOf(battle.matches);
  const next = currentMatch(battle.matches, battle.upNext);
  const pairing =
    next && next.player1.name && next.player2.name ? (
      <>
        <Who name={next.player1.name} src={faceOf(faces, next.player1.name)} /> vs <Who name={next.player2.name} src={faceOf(faces, next.player2.name)} />
      </>
    ) : null;

  return (
    <>
      <dl className="facts">
        <div data-tone="gold">
          <dt>Prize</dt>
          <dd>{battle.prize || 'For the glory'}</dd>
        </div>
        <div>
          <dt>Bracket</dt>
          <dd>{battle.size} players</dd>
        </div>
        {champion ? (
          <div data-tone="gold">
            <dt>Champion</dt>
            <dd>
              <Who name={champion.name} src={faceOf(faces, champion.name)} />
            </dd>
          </div>
        ) : (
          <div>
            <dt>{pairing && next ? `Up Next, ${roundLabel(next.round, rounds)}` : 'Stage'}</dt>
            <dd>{pairing ?? (next ? roundLabel(next.round, rounds) : 'Starting soon')}</dd>
          </div>
        )}
      </dl>

      <section className="board" aria-label="Bracket">
        <Bracket matches={battle.matches} upNext={battle.upNext} faces={faces} />
      </section>
    </>
  );
}

/** A battle taking entries: enter with a slot, and see who is in. */
function EntryView({ battle, mine, signedIn, faces }: { battle: Battle; mine: string | null; signedIn: boolean; faces: Faces }) {
  return (
    <>
      <dl className="facts">
        <div data-tone="gold">
          <dt>Prize</dt>
          <dd>{battle.prize || 'For the glory'}</dd>
        </div>
        <div>
          <dt>Bracket</dt>
          <dd>{battle.size} players</dd>
        </div>
        <div>
          <dt>Entered</dt>
          <dd>{battle.entrants.length}</dd>
        </div>
      </dl>

      <section className="stage event-block" aria-label="Enter this battle">
        <BattleEntry battleId={battle.id} mine={mine} signedIn={signedIn} />
        {battle.entrants.length > 0 && (
          <ul className="entrants">
            {battle.entrants.map((e) => (
              <li key={e.name}>
                {/* The slot they entered with, and their Kick picture beside their name. */}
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
        )}
      </section>
    </>
  );
}

export default async function BattlesPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const [{ b: picked }, session, battles] = await Promise.all([searchParams, getSession(), publicBattles()]);
  // What is on now leads; a past battle is a tab away.
  const current = battles.find((x) => x.status === 'live') ?? battles.find((x) => x.status === 'open') ?? battles[0] ?? null;
  const battle = battles.find((x) => x.id === picked) ?? current;
  // An entry made with !join in chat carries the same Kick name.
  const myName = session?.kick.username.toLowerCase();
  const mine = battle && session ? (battle.entrants.find((e) => e.userId === session.id || e.name.toLowerCase() === myName)?.slot ?? null) : null;

  const others = battles.filter((x) => x.id !== battle?.id).slice(0, 8);
  // Kick profile pictures for the entrants and everyone in the bracket.
  const faces = battle ? await facesFor([...battle.entrants, ...battle.matches.flatMap((m) => [m.player1.name, m.player2.name])], peopleIn({ battles })) : {};

  return (
    <div className="wrap page" data-skin="battle">
      <PageScene name="battle" />
      {battle && battle.status !== 'complete' && <LiveRefresh seconds={10} />}

      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Slot Battles</h1>
          <p className="page-lede">
            Type <b>!join</b> and a slot in chat when entries open. The bracket is drawn at random, each match is one bonus per player, and
            the higher multiplier goes through.
          </p>
        </div>
      </header>

      {!battle ? (
        <p className="empty-sheet">
          <b>No Battle Right Now</b>
          Brackets are drawn live on stream
          {SOCIALS.kick && (
            <>
              {' '}
              at{' '}
              <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
                {SOCIALS.kick.replace('https://', '')}
              </a>
            </>
          )}
          . The next one shows here as soon as it opens.
        </p>
      ) : (
        <>
          <div className="event-head">
            <h2>
              #{battle.number} {battle.name}
            </h2>
            <span className="tag" data-live={battle.status === 'live' || undefined}>
              {STATUS_WORDS[battle.status]}
            </span>
          </div>

          {battle.status === 'open' ? <EntryView battle={battle} mine={mine} signedIn={Boolean(session)} faces={faces} /> : <BracketView battle={battle} faces={faces} />}
        </>
      )}

      {battle && others.length > 0 && (
        <nav className="more" aria-label="More battles">
          <h3>More Battles</h3>
          <div className="tabs">
            {others.map((x) => (
              <Link key={x.id} href={x.id === current?.id ? '/battles' : `/battles?b=${x.id}`}>
                {(x.status === 'live' || x.status === 'open') && <i className="live-dot" aria-hidden />}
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
