import type { Metadata } from 'next';
import Link from 'next/link';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { ProviderEntryForm } from '@/components/ProviderEntry';
import { SlotThumb } from '@/components/SlotPicker';
import { LiveRefresh } from '@/components/StreamActions';
import { PageScene } from '@/components/PageScene';
import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatCount } from '@/lib/format';
import {
  championOf,
  crewsWaiting,
  currentRound,
  leaders,
  memberMultiplier,
  nextMember,
  ROUND_NAMES,
  roundPlayed,
  roundSize,
  sameViewer,
  semisOf,
  takingEntries,
  teamPlayed,
  teamScore,
  type ProviderBattle,
  type ProviderEntry,
  type ProviderRound,
  type ProviderTeam,
} from '@/lib/provider';
import { SITE, SOCIALS } from '@/lib/site';
import { getSession } from '@/server/auth';
import { facesFor } from '@/server/faces';
import { allProviderBattles } from '@/server/provider';

import '../features.css';
import '../stream.css';
import '../provider.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Provider Battles',
  description: `Provider battles on ${SITE.name}'s stream: enter with a slot, join the crew of its provider, and add up the biggest multipliers to win.`,
};

/** How many waiting names each provider shows before the rest are counted. */
const WAITING_SHOWN = 8;
const STATUS_WORDS = { open: 'Entries open', live: 'Live', complete: 'Finished' } as const;

const berries = (n: number) => `${formatCount(n)} Berries`;
const players = (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`;
const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

type Mine = (entry: ProviderEntry) => boolean;

function Crew({ round, team, index, up, mine, faces }: { round: ProviderRound; team: ProviderTeam; index: number; up: number | null; mine: Mine; faces: Faces }) {
  const decided = round.winner !== null;
  const won = round.winner === index;
  const state = won ? 'won' : decided ? 'lost' : 'playing';
  const stamp = round.id === 'final' ? 'Winner' : 'Through';

  return (
    <li className="prov-crew" data-state={state}>
      {team.from && <span className="prov-crew-from">Won {ROUND_NAMES[team.from].toLowerCase()}</span>}
      <h4>{team.provider}</h4>
      {won && <span className="prov-stamp">{stamp}</span>}
      <ol className="prov-members">
        {team.members.map((m, i) => {
          const x = memberMultiplier(m);
          return (
            <li key={m.name.toLowerCase()} data-next={up === i || undefined}>
              <SlotThumb name={m.slot} src={m.image} />
              <span className="prov-member-who">
                <b>
                  <Who name={m.name} src={faceOf(faces, m.name)} />
                </b>
                <i>{m.slot}</i>
              </span>
              <span className="prov-member-side">
                {x !== null ? (
                  <span className="prov-x">{formatMult(x)}</span>
                ) : up === i ? (
                  <span className="tagchip" data-tone="now">
                    Up next
                  </span>
                ) : null}
                {mine(m) && (
                  <span className="tagchip" data-tone={won ? undefined : 'gold'}>
                    You
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="prov-total">
        <span>Crew Total</span>
        <b>{teamPlayed(team) > 0 ? formatMult(teamScore(team)) : '–'}</b>
      </p>
    </li>
  );
}

function Round({ battle, round, mine, faces }: { battle: ProviderBattle; round: ProviderRound; mine: Mine; faces: Faces }) {
  const over = battle.status === 'complete';
  const current = !over && currentRound(battle) === round;
  const up = current ? nextMember(round) : null;
  const winner = round.winner !== null ? round.teams[round.winner] : null;
  const level = leaders(round).length > 1 && !winner;
  const played = roundPlayed(round);

  return (
    <section className="prov-round" data-final={round.id === 'final' || undefined} aria-label={ROUND_NAMES[round.id]}>
      <header className="prov-round-head">
        <h3>{ROUND_NAMES[round.id]}</h3>
        <p>
          {winner
            ? round.id === 'final'
              ? round.picked
                ? `Level at ${formatMult(teamScore(winner))}, so the captain picked: ${winner.provider} wins the battle`
                : `${winner.provider} wins the battle with ${formatMult(teamScore(winner))}`
              : round.picked
                ? `Level at ${formatMult(teamScore(winner))}, so the captain picked: ${winner.provider} goes through`
                : `${winner.provider} goes through with ${formatMult(teamScore(winner))}`
            : level
              ? 'Level on the total and on the best bonus: the captain picks the winner'
              : over
                ? 'Not finished'
                : current
                  ? played
                    ? `Being played, ${played} of ${roundSize(round)} bonuses in`
                    : 'Drawn and about to start'
                  : 'Waiting its turn'}
        </p>
      </header>
      <ol className="prov-crews" data-count={round.teams.length}>
        {round.teams.map((team, i) => (
          <Crew key={`${i}:${team.provider}`} round={round} team={team} index={i} up={up?.team === i ? up.member : null} mine={mine} faces={faces} />
        ))}
      </ol>
    </section>
  );
}

function BattleView({ battle, mine, signedIn, faces }: { battle: ProviderBattle; mine: Mine; signedIn: boolean; faces: Faces }) {
  const over = battle.status === 'complete';
  const champion = championOf(battle);
  const semis = semisOf(battle);
  const open = takingEntries(battle);
  const waiting = crewsWaiting(battle.pool);
  const myEntry = battle.pool.find(mine) ?? null;
  const myCrew = battle.rounds.flatMap((r) => r.teams.flatMap((t) => t.members)).find(mine) ?? null;
  const prize = battle.prize ? (battle.berries > 0 ? `${battle.prize}, plus ${berries(battle.berries)} each` : battle.prize) : battle.berries > 0 ? `${berries(battle.berries)} each` : 'The glory';

  return (
    <>
      <div className="event-head">
        <h2>
          #{battle.number} {battle.name}
        </h2>
        <span className="tag" data-live={!over || undefined}>
          {STATUS_WORDS[battle.status]}
        </span>
      </div>

      <dl className="facts">
        <div data-tone="gold">
          <dt>The Winning Crew Takes</dt>
          <dd>{prize}</dd>
        </div>
        <div>
          <dt>A Crew Is</dt>
          <dd>{players(battle.teamSize)}</dd>
        </div>
        <div>
          <dt>Entered</dt>
          <dd>{formatCount(battle.entered)}</dd>
        </div>
      </dl>

      {over &&
        (champion ? (
          <p className="prov-call">
            <b>{champion.provider} wins!</b>
            {listed(champion.members.map((m) => m.name))} {champion.members.length === 1 ? 'takes' : 'take'} {battle.prize || (battle.berries > 0 ? '' : 'the glory')}
            {battle.berries > 0 && (
              <>
                {battle.prize ? ', plus ' : ''}
                <Art name="coin" className="berry" />
                {berries(battle.berries)} each
              </>
            )}
            .
          </p>
        ) : (
          <p className="prov-call" data-plain>
            This one ended without a winner.
          </p>
        ))}

      {battle.rounds.length === 0 && !over && <p className="page-note">No crews yet. They are drawn at random, live on stream.</p>}

      {[...battle.rounds].reverse().map((round) => (
        <Round key={round.id} battle={battle} round={round} mine={mine} faces={faces} />
      ))}

      {!over && (
        <>
          {open ? (
            <section className="stage event-block prov-enter" aria-label="Enter the provider battle">
              {semis.length > 0 && <p>Semi-final 1 is drawn. Entries stay open for the second one.</p>}
              <ProviderEntryForm
                battleId={battle.id}
                mine={myEntry ? { slot: myEntry.slot, provider: myEntry.provider } : null}
                crew={myCrew ? { slot: myCrew.slot, provider: myCrew.provider } : null}
                signedIn={signedIn}
              />
            </section>
          ) : (
            <p className="page-note">Entries are closed: both semi-finals are drawn, and the winners meet in the final.</p>
          )}

          {open && waiting.length > 0 && (
            <>
              <div className="list-head">
                <h3>Waiting to Be Drawn</h3>
                <span>{formatCount(battle.pool.length)} in the pool</span>
              </div>
              {(
                <ul className="prov-wait">
                  {waiting.map((crew) => {
                    const missing = battle.teamSize - crew.entries.length;
                    return (
                      <li key={crew.provider} data-ready={missing <= 0 || undefined}>
                        <h4>{crew.provider}</h4>
                        <span className="tagchip" data-tone={missing <= 0 ? 'gold' : undefined}>
                          {missing <= 0 ? 'Enough for a crew' : `Needs ${missing} more`}
                        </span>
                        <ul>
                          {crew.entries.slice(0, WAITING_SHOWN).map((e) => (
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
                        {crew.entries.length > WAITING_SHOWN && <p>And {formatCount(crew.entries.length - WAITING_SHOWN)} more.</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

export default async function ProviderBattlesPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const [{ b: picked }, session, battles] = await Promise.all([searchParams, getSession(), allProviderBattles()]);
  // The battle that is running leads, else the newest; the others are a tap away at the foot.
  const current = battles.find((x) => x.status !== 'complete') ?? battles[0] ?? null;
  const battle = battles.find((x) => x.id === picked) ?? current;
  const others = battles.filter((x) => x.id !== battle?.id).slice(0, 8);
  // An entry made with !crew in chat carries the same Kick name.
  const me = session ? { userId: session.id, name: session.kick.username } : null;
  const mine: Mine = (entry) => me !== null && sameViewer(entry, me);
  // Kick profile pictures for every crew member, and for the part of each waiting crew that is listed.
  const faces = battle
    ? await facesFor([
        ...battle.rounds.flatMap((r) => r.teams.flatMap((t) => t.members)),
        ...crewsWaiting(battle.pool).flatMap((crew) => crew.entries.slice(0, WAITING_SHOWN)),
      ])
    : {};

  return (
    <div className="wrap page" data-skin="provider">
      <PageScene name="provider" />
      {battle && battle.status !== 'complete' && <LiveRefresh seconds={8} />}

      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Provider Battles</h1>
          <p className="page-lede">
            Type <b>!crew</b> and a slot in chat to enter. Your slot&apos;s provider is your crew, crews are drawn live on stream, and the one
            whose bonuses add up highest wins.
          </p>
        </div>
      </header>

      {!battle ? (
        <p className="empty-sheet">
          <b>No Provider Battle Right Now</b>
          Crews are drawn live on stream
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
          <BattleView battle={battle} mine={mine} signedIn={Boolean(session)} faces={faces} />
        </>
      )}

      {battle && others.length > 0 && (
        <nav className="more" aria-label="More provider battles">
          <h3>More Provider Battles</h3>
          <div className="tabs">
            {others.map((x) => (
              <Link key={x.id} href={x.id === current?.id ? '/provider-battles' : `/provider-battles?b=${x.id}`}>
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
