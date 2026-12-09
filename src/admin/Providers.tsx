'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import { SlotPicker, SlotThumb } from '@/components/SlotPicker';
import { formatMult } from '@/lib/bracket';
import { formatMoney } from '@/lib/format';
import {
  championOf,
  crewsWaiting,
  currentRound,
  finalOf,
  leaders,
  memberMultiplier,
  nextMember,
  ROUND_NAMES,
  roundDone,
  roundPlayed,
  roundSize,
  semisOf,
  takingEntries,
  TEAM_LIMITS,
  TEAM_SIZES,
  teamScore,
  winnerOf,
  type ProviderBattle as Battle,
  type ProviderMember,
  type ProviderRound,
  type ProviderStatus,
  type ProviderTeam,
} from '@/lib/provider';
import { Card, count, Field, Loading, Pill, Problem, Segmented, Stat, useAction, useLoad, when } from './ui';

/**
 * Provider battles. Open one and viewers enter with `!crew <slot>` in chat or
 * on the Provider battles page; the slot's provider is their crew. Draw a
 * semi-final (a few providers, a few players from each), play every player's
 * slot and type what the bonus paid: the crew whose multipliers add up highest
 * goes through. A second semi-final finds its opponent, and the final is the
 * same players on the same slots. The section looks again every five seconds,
 * so entries from chat show up on their own.
 */

type Answer = { battle?: Battle; battles: Battle[] };
type Send = (route: string, body?: unknown) => Promise<boolean>;

const API = '/api/admin/provider';
const STATUS: Record<ProviderStatus, { tone: 'off' | 'live' | 'ok'; label: string }> = {
  open: { tone: 'live', label: 'Taking entries' },
  live: { tone: 'live', label: 'Live' },
  complete: { tone: 'ok', label: 'Finished' },
};
const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });
const digits = (v: string) => v.replace(/[^\d.]/g, '');
const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const players = (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`;

export function Providers() {
  const { data, setData, error } = useLoad<Answer>(API);
  const [pick, setPick] = useState<string | null>(null);
  // The bet usually stays the same from one bonus to the next, so it outlives them all.
  const [bet, setBet] = useState('');
  // Counts the answers to changes made here, so a slower refresh never puts an older battle back.
  const stamp = useRef(0);

  const adopt = useCallback(
    (res: Answer) => {
      stamp.current += 1;
      setData({ battles: res.battles });
    },
    [setData],
  );

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const at = stamp.current;
      api<Answer>(API).then(
        (res) => {
          if (stamp.current === at) setData(res);
        },
        () => {},
      );
    }, 5000);
    return () => clearInterval(id);
  }, [setData]);

  if (!data) return error ? <Problem text={error} /> : <Loading />;
  const list = data.battles;
  const running = list.find((b) => b.status !== 'complete') ?? null;
  const battle = list.find((b) => b.id === pick) ?? running ?? list[0] ?? null;

  return (
    <>
      <p className="adm-intro">
        Viewers enter with <b>!crew</b> and a slot in chat, or on the Provider Battles page. The slot&apos;s provider is their crew. Draw a
        semi-final, play each player&apos;s slot and type what the bonus paid: the crew whose multipliers add up highest goes through. Draw a
        second semi-final to find its opponent, then start the final, which the same players play again on the same slots.
      </p>

      <NewBattle
        running={running}
        onCreated={(res) => {
          adopt(res);
          setPick(res.battle?.id ?? null);
        }}
      />

      {list.length > 0 && (
        <Card title="Provider Battles">
          <ul className="adm-list">
            {list.map((b) => {
              const champion = championOf(b);
              return (
                <li key={b.id}>
                  <button type="button" aria-current={b.id === battle?.id || undefined} onClick={() => setPick(b.id)}>
                    <b>
                      #{b.number} {b.name}
                    </b>
                    <span>
                      {count(b.entered)} entered
                      {champion ? `, won by ${champion.provider}` : b.status === 'complete' ? ', no winner' : b.rounds.length ? `, ${ROUND_NAMES[b.rounds[b.rounds.length - 1].id].toLowerCase()} drawn` : ', nothing drawn yet'}
                    </span>
                    <Pill tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Pill>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {battle ? (
        <Runner key={battle.id} battle={battle} bet={bet} setBet={setBet} adopt={adopt} onDeleted={() => setPick(null)} />
      ) : (
        <p className="adm-quiet">No provider battle yet. Open the first one above.</p>
      )}
    </>
  );
}

/* ------------------------------------------------------------- the details */

type Details = { name: string; prize: string; berries: string; teamSize: number; maxTeams: number };

const BLANK: Details = { name: '', prize: '', berries: '', teamSize: 3, maxTeams: 3 };
const detailsOf = (b: Battle): Details => ({ name: b.name, prize: b.prize, berries: b.berries ? String(b.berries) : '', teamSize: b.teamSize, maxTeams: b.maxTeams });
const toBody = (d: Details) => ({ ...d, berries: Number(d.berries) || 0 });

function DetailFields({ value, onChange, sizeFixed }: { value: Details; onChange: (next: Details) => void; sizeFixed?: boolean }) {
  const set = (patch: Partial<Details>) => onChange({ ...value, ...patch });
  return (
    <>
      <Field label="Name">
        <input value={value.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="Friday provider battle" required />
      </Field>
      <Field label="Prize for the winning crew (shown on the site)">
        <input value={value.prize} onChange={(e) => set({ prize: e.target.value })} maxLength={60} placeholder="$50 each" />
      </Field>
      <Field label="Berries the site pays each player on the winning crew">
        <input inputMode="numeric" value={value.berries} onChange={(e) => set({ berries: e.target.value.replace(/\D/g, '') })} placeholder="0" />
      </Field>
      <div className="adm-field">
        <span>Players on a crew{sizeFixed ? ' (fixed once a semi-final is drawn)' : ''}</span>
        <Segmented label="Players on a crew" value={value.teamSize} options={TEAM_SIZES.map((n) => ({ value: n, label: String(n) }))} onChange={(teamSize) => set({ teamSize })} disabled={sizeFixed} />
      </div>
      <div className="adm-field">
        <span>Most crews in a semi-final</span>
        <Segmented label="Most crews in a semi-final" value={value.maxTeams} options={TEAM_LIMITS.map((n) => ({ value: n, label: String(n) }))} onChange={(maxTeams) => set({ maxTeams })} />
      </div>
    </>
  );
}

function NewBattle({ running, onCreated }: { running: Battle | null; onCreated: (res: Answer) => void }) {
  const action = useAction();
  const [details, setDetails] = useState(BLANK);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (await action.run(async () => onCreated(await api<Answer>(API, toBody(details))))) setDetails(BLANK);
  }

  return (
    <Card title="New Provider Battle">
      <form className="adm-form" onSubmit={create}>
        <DetailFields value={details} onChange={setDetails} />
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy || running !== null}>
            Open the battle
          </button>
          <span className="adm-quiet">
            {running
              ? `"${running.name}" is still running. End it or delete it before opening another.`
              : 'Entries open as soon as it is created, and the bot tells chat how to enter.'}
          </span>
        </div>
      </form>
      <Problem text={action.error} />
    </Card>
  );
}

/* --------------------------------------------------------------- one battle */

function Runner({ battle, bet, setBet, adopt, onDeleted }: { battle: Battle; bet: string; setBet: (v: string) => void; adopt: (res: Answer) => void; onDeleted: () => void }) {
  const action = useAction();
  const path = `${API}/${battle.id}`;
  const send: Send = (route, body = {}) => action.run(async () => adopt(await api<Answer>(route ? `${path}/${route}` : path, body)));

  const over = battle.status === 'complete';
  const semis = semisOf(battle);
  const final = finalOf(battle);
  const waiting = crewsWaiting(battle.pool);
  const ready = waiting.filter((c) => c.entries.length >= battle.teamSize);
  const canDraw = !over && !final && semis.length < 2;
  const canFinal = !over && !final && semis.length === 2 && semis.every((s) => s.winner !== null);
  const champion = championOf(battle);
  const playing = over ? null : currentRound(battle);
  const up = playing ? nextMember(playing) : null;
  const upNext = playing && up ? playing.teams[up.team].members[up.member] : null;
  // Ending now: the only semi-final's winner takes it, when there is one and nothing else is drawn.
  const heir = !final && semis.length === 1 ? winnerOf(semis[0]) : null;
  const newest = battle.rounds[battle.rounds.length - 1] ?? null;
  const short = ready.length < 2;

  function finish() {
    const question = heir
      ? `End "${battle.name}" here? ${heir.provider} wins it without a final.`
      : `End "${battle.name}" without a winner? Nobody is paid.`;
    if (window.confirm(question)) void send('finish');
  }

  return (
    <>
      <Card
        title={`#${battle.number} ${battle.name}`}
        aside={
          <span className="adm-card-tools">
            <Pill tone={STATUS[battle.status].tone}>{STATUS[battle.status].label}</Pill>
            {canDraw && (
              <button
                type="button"
                className={`adm-btn${semis.every((s) => s.winner !== null) ? ' adm-btn--go' : ''}`}
                disabled={action.busy || short}
                title={short ? `Two providers need ${players(battle.teamSize)} waiting each` : undefined}
                onClick={() => send('draw')}
              >
                Draw semi-final {semis.length + 1}
              </button>
            )}
            {canFinal && (
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy} onClick={() => send('final')}>
                Start the final
              </button>
            )}
            {!over && (
              <button type="button" className="adm-btn" disabled={action.busy} onClick={finish}>
                {heir ? `End here, ${heir.provider} wins` : 'End without a winner'}
              </button>
            )}
            {over && (
              <button type="button" className="adm-btn" disabled={action.busy} onClick={() => send('reopen')}>
                Reopen
              </button>
            )}
          </span>
        }
      >
        <div className="adm-stats">
          <Stat label="Entered" value={count(battle.entered)} />
          <Stat label="Waiting to Be Drawn" value={count(battle.pool.length)} />
          <Stat label="Providers with a Full Crew Waiting" value={count(ready.length)} />
          <Stat label="Winner" value={champion ? champion.provider : '–'} tone={champion ? 'gold' : undefined} />
        </div>
        <p className="adm-quiet">
          {!over &&
            upNext &&
            playing &&
            `Up next in ${ROUND_NAMES[playing.id].toLowerCase()}: ${upNext.name} on ${upNext.slot}, for ${playing.teams[up?.team ?? 0].provider}.`}
          {!over && playing && !upNext && `${ROUND_NAMES[playing.id]} is level on score and on best bonus. Pick its winner below.`}
          {!over && !playing && canFinal && 'Both semi-finals have a winner. Start the final when you are ready.'}
          {!over && !playing && heir && `${heir.provider} won semi-final 1. `}
          {!over &&
            !playing &&
            canDraw &&
            !canFinal &&
            (short
              ? `A semi-final needs at least two providers with ${players(battle.teamSize)} waiting each. ${ready.length === 1 ? `Only ${ready[0].provider} has enough so far.` : 'None has enough so far.'}`
              : `${listed(ready.map((c) => c.provider))} have a full crew waiting. Up to ${battle.maxTeams} of them are picked at random, ${players(battle.teamSize)} each.`)}
          {!over && !playing && heir && ` Draw semi-final 2 to find ${heir.provider} an opponent, or end the battle here and it is theirs.`}
          {over && (champion ? `${champion.provider} won it: ${listed(champion.members.map((m) => m.name))}.` : 'Ended without a winner.')}
          {over && battle.completedAt ? ` Finished ${when(battle.completedAt)}.` : ''}
          {(battle.paidOut?.length ?? 0) > 0 && ` Berries sent: ${listed((battle.paidOut ?? []).map((p) => `${count(p.berries)} to ${p.name}`))}.`}
        </p>
        <Problem text={action.error} />
      </Card>

      {[...battle.rounds].reverse().map((round) => (
        <Round key={round.id} battle={battle} round={round} newest={round === newest} current={round === playing} bet={bet} setBet={setBet} busy={action.busy} send={send} />
      ))}

      <Card title={`Waiting to Be Drawn (${count(battle.pool.length)})`}>
        {waiting.length === 0 ? (
          <p className="adm-quiet">
            {over || !takingEntries(battle) ? 'Nobody was left waiting.' : 'Nobody is waiting. Entries show here as chat sends them, or add one yourself below.'}
          </p>
        ) : (
          <div className="pv-wait">
            {waiting.map((crew) => {
              const missing = battle.teamSize - crew.entries.length;
              return (
                <section key={crew.provider} className="pv-wait-crew">
                  <header>
                    <h3>{crew.provider}</h3>
                    <Pill tone={missing <= 0 ? 'ok' : 'off'}>{missing <= 0 ? `${count(crew.entries.length)} waiting, enough for a crew` : `${count(crew.entries.length)} waiting, needs ${missing} more`}</Pill>
                  </header>
                  <ol className="cl-rows">
                    {crew.entries.map((e) => (
                      <li key={e.name.toLowerCase()} className="cl-row">
                        <SlotThumb name={e.slot} src={e.image} />
                        <span className="hn-main">
                          <span className="hn-game">
                            <b>{e.name}</b>
                          </span>
                          <i>{[e.slot, when(e.at)].filter(Boolean).join(', ')}</i>
                        </span>
                        <span className="cl-actions">
                          <button type="button" className="adm-btn" disabled={action.busy} aria-label={`Remove ${e.name} from the pool`} onClick={() => send('remove', { name: e.name })}>
                            Remove
                          </button>
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              );
            })}
          </div>
        )}
        {takingEntries(battle) ? (
          <AddEntry busy={action.busy} send={send} />
        ) : (
          !over && <p className="adm-quiet cl-gap">Entries are closed: both semi-finals are drawn.</p>
        )}
      </Card>

      <Settings battle={battle} busy={action.busy} send={send} />

      <Card title="Delete">
        <div className="adm-form-actions">
          <button
            type="button"
            className="adm-btn adm-btn--danger"
            disabled={action.busy}
            onClick={async () => {
              if (!window.confirm(`Delete "${battle.name}"? It goes from the site and this list, and cannot be brought back. Berries already paid stay paid.`)) return;
              if (await send('delete')) onDeleted();
            }}
          >
            Delete this provider battle
          </button>
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- one round */

type RoundProps = { battle: Battle; round: ProviderRound; newest: boolean; current: boolean; bet: string; setBet: (v: string) => void; busy: boolean; send: Send };

function Round({ battle, round, newest, current, bet, setBet, busy, send }: RoundProps) {
  const over = battle.status === 'complete';
  // A semi-final cannot change while the final stands on it.
  const locked = over || (round.id !== 'final' && finalOf(battle) !== null);
  const level = leaders(round);
  const tied = level.length > 1;
  const up = current ? nextMember(round) : null;
  const done = roundDone(round);

  return (
    <Card
      title={ROUND_NAMES[round.id]}
      aside={
        <span className="adm-card-tools">
          {round.winner !== null ? (
            <Pill tone="ok">{round.picked ? `${round.teams[round.winner].provider} picked as winner` : `${round.teams[round.winner].provider} won`}</Pill>
          ) : tied ? (
            <Pill tone="live">Level: pick the winner</Pill>
          ) : (
            <Pill tone={current && !over ? 'live' : 'off'}>
              {roundPlayed(round)} of {roundSize(round)} bonuses played
            </Pill>
          )}
          {!locked && !done && (
            <label className="adm-inline pv-bet">
              Bet, in dollars
              <input inputMode="decimal" value={bet} onChange={(e) => setBet(digits(e.target.value))} placeholder="2" aria-label="Bet for the next bonus, in dollars" />
            </label>
          )}
          {current && !locked && roundSize(round) - roundPlayed(round) > 1 && (
            <button type="button" className="adm-btn adm-btn--go" disabled={busy} title="Chance picks whose bonus you play next" onClick={() => send('roll', { round: round.id })}>
              {round.upNext && up?.team === round.upNext.team && up.member === round.upNext.member ? 'Roll again' : 'Roll random'}
            </button>
          )}
          {!over && newest && roundPlayed(round) === 0 && (
            <button
              type="button"
              className="adm-btn"
              disabled={busy}
              title={round.id === 'final' ? 'The semi-finals stay as they are' : 'Its players go back to waiting'}
              onClick={() => send('cancel', { round: round.id })}
            >
              Take this round back
            </button>
          )}
        </span>
      }
    >
      {!locked && !done && (
        <p className="adm-quiet">
          Type what each bonus paid and save it. The bet is used for every bonus until you change it. A crew&apos;s score is its multipliers added
          up; level scores go to the crew with the best single bonus.
        </p>
      )}
      {locked && !over && <p className="adm-quiet">The final is built on this semi-final. Take the final back to change a result here.</p>}
      <div className="pv-crews">
        {round.teams.map((team, t) => (
          <Crew
            key={`${t}:${team.provider}`}
            round={round}
            team={team}
            index={t}
            locked={locked}
            canPick={!locked && tied && level.includes(t) && round.winner !== t}
            upMember={up?.team === t ? up.member : null}
            bet={bet}
            busy={busy}
            send={send}
          />
        ))}
      </div>
    </Card>
  );
}

type CrewProps = { round: ProviderRound; team: ProviderTeam; index: number; locked: boolean; canPick: boolean; upMember: number | null; bet: string; busy: boolean; send: Send };

function Crew({ round, team, index, locked, canPick, upMember, bet, busy, send }: CrewProps) {
  const won = round.winner === index;
  const state = won ? 'won' : round.winner !== null ? 'lost' : 'playing';
  return (
    <section className="pv-crew" data-state={state}>
      <header className="pv-crew-head">
        <h3>{team.provider}</h3>
        <b>{team.members.some((m) => m.payout !== null) ? formatMult(teamScore(team)) : '–'}</b>
      </header>
      {team.from && <p className="pv-note">Won {ROUND_NAMES[team.from].toLowerCase()}</p>}
      <ol className="pv-members">
        {team.members.map((member, m) => (
          <Member
            // A player and a round make one bonus: what was typed for another must not stay.
            key={`${round.id}:${member.name.toLowerCase()}`}
            where={{ round: round.id, team: index, member: m }}
            member={member}
            locked={locked}
            isNext={upMember === m}
            bet={bet}
            busy={busy}
            send={send}
          />
        ))}
      </ol>
      {(won || canPick) && (
        <div className="pv-crew-foot">
          {won && <Pill tone="ok">{round.id === 'final' ? 'Winner of the battle' : round.picked ? 'Picked as winner' : 'Winner'}</Pill>}
          {canPick && (
            <button type="button" className="adm-btn adm-btn--go" disabled={busy} onClick={() => send('pick', { round: round.id, team: index })}>
              Pick {team.provider} as winner
            </button>
          )}
        </div>
      )}
    </section>
  );
}

type MemberProps = { where: { round: string; team: number; member: number }; member: ProviderMember; locked: boolean; isNext: boolean; bet: string; busy: boolean; send: Send };

function Member({ where, member, locked, isNext, bet, busy, send }: MemberProps) {
  const [payout, setPayout] = useState('');
  const played = member.payout !== null;
  const typed = Number(bet) > 0 && payout !== '' ? Number(payout) / Number(bet) : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (await send('result', { ...where, bet, payout })) setPayout('');
  }

  return (
    <li className="pv-member" data-next={(isNext && !locked) || undefined}>
      <div className="pv-member-who">
        <SlotThumb name={member.slot} src={member.image} />
        <span className="hn-main">
          <span className="hn-game">
            <b>{member.name}</b>
          </span>
          <i>{member.slot}</i>
        </span>
        {isNext && !locked && <Pill tone="live">Up Next</Pill>}
      </div>

      {played && member.bet !== null && member.payout !== null && (
        <div className="pv-member-result">
          <p>
            <b>{formatMult(memberMultiplier(member) ?? 0)}</b>
            <span>
              {money(member.payout)} on a {money(member.bet)} bet
            </span>
          </p>
          {!locked && (
            <button type="button" className="adm-btn" disabled={busy} aria-label={`Undo ${member.name}'s result`} onClick={() => send('undo', where)}>
              Undo
            </button>
          )}
        </div>
      )}

      {!played && !locked && (
        <form className="pv-member-form" onSubmit={save}>
          <label className="adm-field">
            <span>{typed !== null ? `What it paid (${formatMult(typed)})` : 'What it paid, in dollars'}</span>
            <input inputMode="decimal" value={payout} onChange={(e) => setPayout(digits(e.target.value))} placeholder="0" aria-label={`What ${member.name}'s bonus paid, in dollars`} required />
          </label>
          <button type="submit" className="adm-btn adm-btn--go" disabled={busy}>
            Save
          </button>
        </form>
      )}

      {!played && locked && <p className="pv-note">Not played.</p>}
    </li>
  );
}

/* ------------------------------------------------------- pool and settings */

function AddEntry({ busy, send }: { busy: boolean; send: Send }) {
  const [name, setName] = useState('');
  const [slot, setSlot] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await send('add', { name, slot })) {
      setName('');
      setSlot('');
    }
  }

  return (
    <form className="adm-form adm-form--row" onSubmit={add}>
      <Field label="Add an entry for">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Viewer's Kick name" autoComplete="off" required />
      </Field>
      <div className="adm-field">
        <span>Slot (its provider sets the crew)</span>
        <SlotPicker value={slot} onChange={setSlot} placeholder="Search slots" ariaLabel="The slot to enter with" required />
      </div>
      <div className="adm-form-actions">
        <button type="submit" className="adm-btn" disabled={busy}>
          Add to the pool
        </button>
      </div>
    </form>
  );
}

/** The name, prize and sizes. Typed here and saved with the button, so a refresh never changes a field mid-word. */
function Settings({ battle, busy, send }: { battle: Battle; busy: boolean; send: Send }) {
  const [details, setDetails] = useState(() => detailsOf(battle));
  const [saved, setSaved] = useState(false);
  const stored = JSON.stringify(detailsOf(battle));
  const changed = JSON.stringify(details) !== stored;

  // After a save, show what the server kept (a name loses its extra spaces).
  useEffect(() => {
    if (saved) setDetails(JSON.parse(stored) as Details);
  }, [saved, stored]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaved(await send('', toBody(details)));
  }

  return (
    <Card title="Details" aside={saved && !changed ? <span className="adm-ok">Saved</span> : null}>
      <form className="adm-form" onSubmit={save}>
        <DetailFields
          value={details}
          sizeFixed={battle.rounds.length > 0}
          onChange={(next) => {
            setDetails(next);
            setSaved(false);
          }}
        />
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn" disabled={busy || !changed}>
            Save the details
          </button>
          <span className="adm-quiet">The number of crews counts from the next semi-final drawn. Berries are paid when the battle is won.</span>
        </div>
      </form>
    </Card>
  );
}
