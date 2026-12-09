'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Bracket, type BracketHandlers } from '@/components/Bracket';
import { api } from '@/components/client';
import { SlotThumb } from '@/components/SlotPicker';
import {
  BRACKET_SIZES,
  championOf,
  currentMatch,
  decideMatch,
  decidedCount,
  matchEdits,
  matchReady,
  matchScored,
  mergeMatches,
  playableMatches,
  resetMatch,
  seedPlace,
  seedsOf,
  setMultiplier,
  tidy,
  updatePlayer,
  type MatchEdit,
} from '@/lib/bracket';
import type { Battle, BattleStatus, Fighter, Match } from '@/lib/types';
import { Card, Field, Loading, Pill, Problem, SaveStatus, Segmented, Stat, useAction, useAutosave, useLoad } from './ui';

/**
 * Slot battles. Create a bracket, then run it from the chart itself: type the
 * first-round names and pick each player's slot in the cards (or open
 * entries on the site and draw the bracket from them), publish, enter both
 * multipliers per match and it decides itself. Undoing a result clears every
 * round it fed. Everything saves by itself, and only what changed is sent: the
 * streamer and a mod can both have the bracket open, and the page looks at the
 * server every few seconds to show what the other has typed.
 */

type Answer = { battle?: Battle; battles: Battle[] };

const API = '/api/admin/battles';
const STATUS: Record<BattleStatus, { tone: 'off' | 'live' | 'ok'; label: string }> = {
  draft: { tone: 'off', label: 'Draft, hidden' },
  open: { tone: 'live', label: 'Taking entries' },
  live: { tone: 'live', label: 'Live' },
  complete: { tone: 'ok', label: 'Complete' },
};
const NO_SLOT = { slot: '', provider: undefined, image: undefined };

export function Battles() {
  const { data, setData, error } = useLoad<Answer>(API);
  const [pick, setPick] = useState<string | null>(null);

  if (!data) return error ? <Problem text={error} /> : <Loading />;
  const list = data.battles;
  const battle = list.find((b) => b.id === pick) ?? list.find((b) => b.status === 'live' || b.status === 'open') ?? list[0] ?? null;

  return (
    <>
      <p className="adm-intro">
        Head-to-head slot battles. Create a bracket, then type the players and pick their slots straight into the chart, or open entries on
        the site and draw it from whoever entered. Publish it, enter both multipliers on each match and decide it: the higher multiplier goes
        through, a tie goes to player 1.
      </p>

      <NewBattle
        onCreated={(res) => {
          setData(res);
          setPick(res.battle?.id ?? null);
        }}
      />

      {list.length > 0 && (
        <Card title="Battles">
          <ul className="adm-list">
            {list.map((b) => {
              const champion = championOf(b.matches);
              return (
                <li key={b.id}>
                  <button type="button" aria-current={b.id === battle?.id || undefined} onClick={() => setPick(b.id)}>
                    <b>
                      #{b.number} {b.name}
                    </b>
                    <span>
                      {b.size} players{b.prize ? `, ${b.prize}` : ''}
                      {champion ? `, won by ${champion.name}` : `, ${decidedCount(b.matches)}/${b.matches.length} decided`}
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
        <Editor key={battle.id} battle={battle} onList={(battles) => setData({ battles })} onDeleted={(battles) => (setData({ battles }), setPick(null))} />
      ) : (
        <p className="adm-quiet">No battles yet. Create one above.</p>
      )}
    </>
  );
}

function NewBattle({ onCreated }: { onCreated: (res: Answer) => void }) {
  const action = useAction();
  const [name, setName] = useState('');
  const [prize, setPrize] = useState('');
  const [size, setSize] = useState(8);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (await action.run(async () => onCreated(await api<Answer>(API, { name, prize, size })))) {
      setName('');
      setPrize('');
    }
  }

  return (
    <Card title="New Battle">
      <form className="adm-form" onSubmit={create}>
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Sunday slot battle" required />
        </Field>
        <Field label="Prize (shown on the site)">
          <input value={prize} onChange={(e) => setPrize(e.target.value)} maxLength={40} placeholder="$250" />
        </Field>
        <div className="adm-field">
          <span>Players</span>
          <Segmented label="Players" value={size} options={BRACKET_SIZES.map((n) => ({ value: n, label: String(n) }))} onChange={setSize} />
        </div>
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy}>
            Create the bracket
          </button>
          <span className="adm-quiet">Starts as a hidden draft.</span>
        </div>
      </form>
      <Problem text={action.error} />
    </Card>
  );
}

type Draft = { name: string; prize: string; matches: Match[] };
type Changes = { name?: string; prize?: string; edits?: MatchEdit[] };

const draftOf = (b: Battle): Draft => ({ name: b.name, prize: b.prize, matches: b.matches });
const sameText = (a: string, b: string) => tidy(a) === tidy(b);

/** What `now` changes in `then`: the body of a save, empty when they agree. */
function changesIn(then: Draft, now: Draft): Changes {
  const out: Changes = {};
  if (!sameText(then.name, now.name)) out.name = now.name;
  if (!sameText(then.prize, now.prize)) out.prize = now.prize;
  const edits = matchEdits(then.matches, now.matches);
  if (edits.length) out.edits = edits;
  return out;
}

/** This page's draft brought up to the server's battle: what was not changed here since `seen` follows the server. */
function caughtUp(seen: Draft, mine: Draft, theirs: Battle): Draft {
  const line = (was: string, typed: string, stored: string) => (!sameText(was, typed) || sameText(stored, typed) ? typed : stored);
  const next: Draft = {
    name: line(seen.name, mine.name, theirs.name),
    prize: line(seen.prize, mine.prize, theirs.prize),
    matches: mergeMatches(seen.matches, mine.matches, theirs.matches),
  };
  return JSON.stringify(next) === JSON.stringify(mine) ? mine : next;
}

/** A match with both multipliers in decides itself this long after the last one was typed. */
const DECIDE_AFTER = 3000;
/** With only one multiplier in, it stops waiting for the other after this long: the page that types it decides. */
const DECIDE_GIVE_UP = 20_000;
/** How often the page looks at the server, for entries from chat and for what a mod has typed. */
const LOOK_EVERY = 4000;
/** How long after its own save the page leaves the server alone (the store trusts a read for a second). */
const SETTLE_MS = 1500;

function Editor({ battle, onList, onDeleted }: { battle: Battle; onList: (battles: Battle[]) => void; onDeleted: (battles: Battle[]) => void }) {
  const [t, setT] = useState<Draft>(() => draftOf(battle));
  const [status, setStatus] = useState(battle.status);
  const [entrants, setEntrants] = useState(battle.entrants);
  const [upNext, setUpNext] = useState(battle.upNext ?? null);
  const [paste, setPaste] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const action = useAction();
  const latest = useRef(t);
  latest.current = t;
  /** The server's copy this page was last in step with. A save sends only what differs from it. */
  const seen = useRef<Draft>(draftOf(battle));
  /** Counts what this page sends and hears back, so a look at the server that crossed one is thrown away. */
  const stamp = useRef(0);
  /** When this page last heard back about something it sent. */
  const heard = useRef(0);
  const path = `${API}/${battle.id}`;

  /**
   * Take the server's battle. `since` is the draft it answers (what was just
   * sent), or the copy last seen: whatever was typed after that stays.
   */
  const adopt = (res: Answer, since: Draft = seen.current) => {
    onList(res.battles);
    const b = res.battle ?? res.battles.find((x) => x.id === battle.id);
    if (!b) return;
    setStatus(b.status);
    setEntrants(b.entrants);
    setUpNext(b.upNext ?? null);
    seen.current = draftOf(b);
    setT((cur) => caughtUp(since, cur, b));
  };
  const adoptRef = useRef(adopt);
  adoptRef.current = adopt;

  /** Send something and take the answer, with the stamp moved on either side of it. */
  const send = async (url: string, body: unknown, since?: Draft) => {
    stamp.current += 1;
    try {
      adopt(await api<Answer>(url, body), since);
    } finally {
      stamp.current += 1;
      heard.current = Date.now();
    }
  };

  const saveState = useAutosave(
    t,
    async (value) => {
      const body = changesIn(seen.current, value);
      if (Object.keys(body).length === 0) return;
      try {
        await send(path, body, value);
        setSaveError('');
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Could not save.');
        throw err;
      }
    },
    700,
    (value) => Object.keys(changesIn(seen.current, value)).length > 0,
  );

  // Viewers keep entering, and a mod may be typing multipliers into this same
  // bracket: look at the server every few seconds and take in what changed.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      // On a host with several copies of the site, a read can be a second behind
      // a write made through another copy: straight after a save, wait for the next look.
      if (Date.now() - heard.current < SETTLE_MS) return;
      const at = stamp.current;
      api<Answer>(API).then(
        (res) => {
          if (stamp.current === at) adoptRef.current(res);
        },
        () => {},
      );
    }, LOOK_EVERY);
    return () => clearInterval(id);
  }, []);

  const edit = (fn: (matches: Match[]) => Match[]) => setT((cur) => ({ ...cur, matches: fn(cur.matches) }));

  // A match is over once both multipliers are in. It is decided a few seconds
  // after the last one was typed here, so nobody has to press anything and the
  // stream widget moves on. An undone match waits until a multiplier changes.
  // `due` holds when each match's multipliers were last typed on this page; if
  // the other multiplier is someone else's and has not arrived yet, the match
  // waits a little for it.
  const due = useRef(new Map<string, number>());
  const arm = (id: string) => due.current.set(id, Date.now());
  const disarm = (id: string) => due.current.delete(id);
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      for (const [id, typedAt] of due.current) {
        const m = latest.current.matches.find((x) => x.id === id);
        if (!m || m.winner || now - typedAt > DECIDE_GIVE_UP) due.current.delete(id);
        else if (now - typedAt >= DECIDE_AFTER && matchReady(m) && matchScored(m)) {
          due.current.delete(id);
          setT((cur) => ({ ...cur, matches: decideMatch(cur.matches, id) }));
        }
      }
    }, 500);
    return () => clearInterval(timer);
  }, []);

  const handlers: BracketHandlers = {
    onPlayer: (id, which, patch) => edit((all) => updatePlayer(all, id, which, patch)),
    onMult: (id, which, value) => {
      edit((all) => setMultiplier(all, id, which, value));
      arm(id);
    },
    onDecide: (id) => {
      disarm(id);
      edit((all) => decideMatch(all, id));
    },
    onReset: (id) => {
      disarm(id);
      edit((all) => resetMatch(all, id));
    },
  };

  const seeds = seedsOf(t.matches);
  const filled = seeds.filter((p) => p.name.trim()).length;
  const next = currentMatch(t.matches, upNext);
  const rolled = next !== null && next.id === upNext;
  const toPlay = playableMatches(t.matches).length;
  const champion = championOf(t.matches);
  const anyDecided = t.matches.some((m) => m.winner);

  /** Put players into the first round in seed order. */
  const seat = (all: Match[], players: Fighter[]) =>
    players.reduce((acc, p, i) => {
      const { matchId, which } = seedPlace(i);
      return updatePlayer(acc, matchId, which, { ...NO_SLOT, ...p });
    }, all);

  const shuffle = () =>
    edit((all) => {
      const pool = seedsOf(all);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return seat(all, pool);
    });

  // Fills first-round names in seed order, leaving matches already played alone.
  const applyPaste = () => {
    const names = (paste ?? '')
      .split(/\r?\n|,/)
      .map((s) => s.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, seeds.length);
    edit((all) => {
      const played = new Set(all.filter((m) => m.round === 0 && m.winner).map((m) => m.id));
      return names.reduce((acc, name, i) => {
        const { matchId, which } = seedPlace(i);
        return played.has(matchId) ? acc : updatePlayer(acc, matchId, which, { name });
      }, all);
    });
    setPaste(null);
  };

  // The stage changes at once, along with whatever is typed and not saved yet.
  const setTo = (to: 'draft' | 'open' | 'live') =>
    action.run(() => {
      const value = latest.current;
      return send(path, { ...changesIn(seen.current, value), status: to }, value);
    });

  const draw = () => action.run(() => send(`${path}/draw`, {}));
  const roll = () => action.run(() => send(`${path}/roll`, {}));

  return (
    <>
      <Card
        title={`#${battle.number} ${t.name || 'Untitled Battle'}`}
        aside={
          <span className="adm-card-tools">
            <SaveStatus state={saveState} />
            <Pill tone={STATUS[status].tone}>{STATUS[status].label}</Pill>
            {status === 'draft' && (
              <button type="button" className="adm-btn" disabled={action.busy} onClick={() => setTo('open')}>
                Open entries
              </button>
            )}
            {status === 'open' && (
              <button type="button" className="adm-btn" disabled={action.busy} onClick={() => setTo('draft')}>
                Hide
              </button>
            )}
            {status === 'draft' || status === 'open' ? (
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy || filled < 2} onClick={() => setTo('live')}>
                Publish the bracket
              </button>
            ) : (
              <button type="button" className="adm-btn" disabled={action.busy} onClick={() => setTo('draft')}>
                Unpublish
              </button>
            )}
          </span>
        }
      >
        <div className="adm-form">
          <Field label="Name">
            <input value={t.name} onChange={(e) => setT((c) => ({ ...c, name: e.target.value }))} maxLength={60} />
          </Field>
          <Field label="Prize">
            <input value={t.prize} onChange={(e) => setT((c) => ({ ...c, prize: e.target.value }))} maxLength={40} placeholder="$250" />
          </Field>
        </div>
        <div className="adm-stats">
          <Stat label="Players" value={`${filled} / ${battle.size}`} tone={filled === battle.size ? 'up' : undefined} />
          <Stat label="Decided" value={`${decidedCount(t.matches)} / ${t.matches.length}`} />
          <Stat label={rolled ? 'Up Next, by the Roll' : 'Up Next'} value={next ? `${next.player1.name} v ${next.player2.name}` : '–'} />
          <Stat label="Champion" value={champion ? champion.name : '–'} tone={champion ? 'gold' : undefined} />
        </div>
        <Problem text={saveError || action.error} />
      </Card>

      {(status === 'open' || entrants.length > 0) && (
        <Card
          title={`Entries from the Site (${entrants.length})`}
          aside={
            <button
              type="button"
              className="adm-btn adm-btn--go"
              disabled={action.busy || anyDecided || entrants.length < 2}
              title={anyDecided ? 'Undo every result to draw again' : undefined}
              onClick={draw}
            >
              Draw the bracket from these
            </button>
          }
        >
          {entrants.length === 0 ? (
            <p className="adm-quiet">Nobody has entered yet. Viewers enter on the battles page with the slot they want played.</p>
          ) : (
            <>
              <p className="adm-quiet">
                The draw picks {Math.min(battle.size, entrants.length)} of them at random and seats them in the first round, replacing what is there.
              </p>
              <ul className="adm-log adm-log--scroll">
                {entrants.map((e) => (
                  <li key={e.name}>
                    <span className="adm-entry">
                      <SlotThumb name={e.slot} src={e.image} />
                      <span>
                        <b>{e.name}</b>: {e.slot}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="adm-btn"
                      disabled={action.busy}
                      onClick={() => action.run(() => send(`${path}/entrants`, { remove: e.name }))}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      <Card
        title="Bracket"
        aside={
          <span className="adm-card-tools">
            {toPlay > 0 && (
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy} title="Chance picks which waiting match you play next" onClick={roll}>
                {rolled ? 'Roll again' : 'Roll random'}
              </button>
            )}
            <button type="button" className="adm-btn" onClick={() => setPaste((p) => (p === null ? '' : null))}>
              {paste === null ? 'Paste names' : 'Cancel'}
            </button>
            <button type="button" className="adm-btn" disabled={anyDecided} title={anyDecided ? 'Undo every result to reshuffle' : undefined} onClick={shuffle}>
              Shuffle seeds
            </button>
          </span>
        }
      >
        {paste !== null && (
          <div className="adm-paste">
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="One name per line, or separated by commas, in seed order" rows={5} autoFocus />
            <button type="button" className="adm-btn adm-btn--go" disabled={!paste.trim()} onClick={applyPaste}>
              Fill the players
            </button>
          </div>
        )}
        <p className="adm-quiet">
          Type names into the first round and pick each player&apos;s slot under their name. Enter both multipliers and the match decides
          itself a few seconds later (press Enter to decide at once): the winner moves on with their slot, which you can change in the next
          round. Two people can have this open together, and each sees what the other types.
          {rolled && next ? ` The roll chose ${next.player1.name} v ${next.player2.name} to play next.` : ''}
        </p>
        <Bracket matches={t.matches} handlers={handlers} upNext={upNext} />
      </Card>

      <Card title="Delete">
        <div className="adm-form-actions">
          <button
            type="button"
            className="adm-btn adm-btn--danger"
            disabled={action.busy}
            onClick={() =>
              window.confirm(`Delete "${battle.name}"? It goes from the site and this list, and cannot be brought back.`) &&
              action.run(async () => onDeleted((await api<Answer>(`${path}/delete`, {})).battles))
            }
          >
            Delete this battle
          </button>
        </div>
      </Card>
    </>
  );
}
