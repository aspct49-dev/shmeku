'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Bracket, type BracketHandlers } from '@/components/Bracket';
import { api } from '@/components/client';
import { BRACKET_SIZES, championOf, currentMatch, decideMatch, decidedCount, resetMatch, seedPlace, seedsOf, setMultiplier, updatePlayer } from '@/lib/bracket';
import type { Battle, BattleStatus, Fighter, Match } from '@/lib/types';
import { Card, Field, Loading, Pill, Problem, SaveStatus, Segmented, Stat, useAction, useAutosave, useLoad } from './ui';

/**
 * Slot battles. Create a bracket, then run it from the chart itself: type the
 * first-round names and pick each player's Roobet slot in the cards (or open
 * entries on the site and draw the bracket from them), publish, enter both
 * multipliers per match and decide it. Undoing a result clears every round it
 * fed. Everything saves by itself; the server re-checks the whole bracket on
 * every save.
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

function Editor({ battle, onList, onDeleted }: { battle: Battle; onList: (battles: Battle[]) => void; onDeleted: (battles: Battle[]) => void }) {
  const [t, setT] = useState<Draft>({ name: battle.name, prize: battle.prize, matches: battle.matches });
  const [status, setStatus] = useState(battle.status);
  const [entrants, setEntrants] = useState(battle.entrants);
  const [paste, setPaste] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const action = useAction();
  const latest = useRef(t);
  latest.current = t;
  const path = `${API}/${battle.id}`;

  /** Take what the server says about this battle that is not being typed here. */
  const adopt = (res: Answer) => {
    onList(res.battles);
    if (res.battle) {
      setStatus(res.battle.status);
      setEntrants(res.battle.entrants);
    }
  };

  const saveState = useAutosave(t, async (value) => {
    try {
      const res = await api<Answer>(path, value);
      setSaveError('');
      adopt(res);
      // The server settles the bracket and adds the slot art: take its copy if
      // it differs and nothing was typed in the meantime.
      const settled = res.battle?.matches;
      if (settled && latest.current === value && JSON.stringify(settled) !== JSON.stringify(value.matches)) {
        setT((cur) => (cur === value ? { ...cur, matches: settled } : cur));
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save.');
      throw err;
    }
  });

  // While entries are open, viewers keep arriving: look again every few seconds.
  useEffect(() => {
    if (status !== 'open') return;
    const id = setInterval(() => {
      api<Answer>(API).then(
        (res) => {
          const mine = res.battles.find((b) => b.id === battle.id);
          if (mine) setEntrants(mine.entrants);
        },
        () => {},
      );
    }, 8000);
    return () => clearInterval(id);
  }, [status, battle.id]);

  const edit = (fn: (matches: Match[]) => Match[]) => setT((cur) => ({ ...cur, matches: fn(cur.matches) }));
  const handlers: BracketHandlers = {
    onPlayer: (id, which, patch) => edit((all) => updatePlayer(all, id, which, patch)),
    onMult: (id, which, value) => edit((all) => setMultiplier(all, id, which, value)),
    onDecide: (id) => edit((all) => decideMatch(all, id)),
    onReset: (id) => edit((all) => resetMatch(all, id)),
  };

  const seeds = seedsOf(t.matches);
  const filled = seeds.filter((p) => p.name.trim()).length;
  const next = currentMatch(t.matches);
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

  const setTo = (to: 'draft' | 'open' | 'live') => action.run(async () => adopt(await api<Answer>(path, { ...latest.current, status: to })));

  const draw = () =>
    action.run(async () => {
      const res = await api<Answer>(`${path}/draw`, {});
      adopt(res);
      if (res.battle) setT((cur) => ({ ...cur, matches: res.battle!.matches }));
    });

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
          <Stat label="Up Next" value={next ? `${next.player1.name} v ${next.player2.name}` : '–'} />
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
                    <span>
                      <b>{e.name}</b>: {e.slot}
                    </span>
                    <button
                      type="button"
                      className="adm-btn"
                      disabled={action.busy}
                      onClick={() => action.run(async () => adopt(await api<Answer>(`${path}/entrants`, { remove: e.name })))}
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
          Type names into the first round and pick each player&apos;s slot under their name. Enter both multipliers, then decide the winner:
          they move on with their slot, which you can change in the next round if they play a different one.
        </p>
        <Bracket matches={t.matches} handlers={handlers} />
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
