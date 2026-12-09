'use client';

import { useRef, useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import { SlotPicker, SlotThumb } from '@/components/SlotPicker';
import { formatMult } from '@/lib/bracket';
import { formatMoney } from '@/lib/format';
import { bonusMultiplier, HUNT_BADGES, huntStats } from '@/lib/hunt';
import type { Slot } from '@/lib/slots';
import type { Bonus, Hunt, HuntStatus } from '@/lib/types';
import { Card, count, Field, Loading, Pill, Problem, SaveStatus, Segmented, Stat, useAction, useAutosave, useLoad } from './ui';

/**
 * Bonus hunts. Create a hunt, add bonuses as they are bought (pick a slot and
 * it is added at the current bet), switch to Opening and type each payout as it
 * lands: Enter jumps to the next one. The editor saves by itself; the bonus
 * hunts page always leads with the hunt in progress.
 */

type Answer = { hunt?: Hunt; hunts: Hunt[] };

const API = '/api/admin/hunts';
const STAGES: { value: HuntStatus; label: string }[] = [
  { value: 'collecting', label: 'Collecting' },
  { value: 'opening', label: 'Opening' },
  { value: 'finished', label: 'Finished' },
];
const STAGE_TONE = { collecting: 'off', opening: 'live', finished: 'ok' } as const;
const money = (n: number | null) => (n === null ? '–' : formatMoney(n, { cents: true }));
/** A typed amount, or null when it is not one yet. */
const num = (raw: string) => {
  const n = Number(raw.replace(/,/g, ''));
  return raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};
const newId = () => Math.random().toString(36).slice(2, 10);

export function Hunts() {
  const { data, setData, error } = useLoad<Answer>(API);
  const [pick, setPick] = useState<string | null>(null);

  if (!data) return error ? <Problem text={error} /> : <Loading />;
  const hunts = data.hunts;
  const hunt = hunts.find((h) => h.id === pick) ?? hunts[0] ?? null;

  return (
    <>
      <p className="adm-intro">
        Add bonuses as you buy them, switch to Opening and type each payout as it lands (Enter jumps to the next one). Everything saves on its
        own, and the bonus hunts page follows along.
      </p>

      <NewHunt
        onCreated={(res) => {
          setData(res);
          setPick(res.hunt?.id ?? null);
        }}
      />

      {hunts.length > 1 && (
        <div className="adm-tabs">
          {hunts.slice(0, 12).map((h) => (
            <button key={h.id} type="button" aria-selected={h.id === hunt?.id} onClick={() => setPick(h.id)}>
              #{h.number} {h.name}
            </button>
          ))}
        </div>
      )}

      {hunt ? (
        <Editor key={hunt.id} initial={hunt} onSaved={(list) => setData({ hunts: list })} onDeleted={(list) => (setData({ hunts: list }), setPick(null))} />
      ) : (
        <p className="adm-quiet">No hunts yet. Create the first one above.</p>
      )}
    </>
  );
}

function NewHunt({ onCreated }: { onCreated: (res: Answer) => void }) {
  const action = useAction();
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [prize, setPrize] = useState('');
  const [guessing, setGuessing] = useState(true);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (await action.run(async () => onCreated(await api<Answer>(API, { name, startBalance: start, guessing, guessPrize: Number(prize) || 0 })))) {
      setName('');
      setStart('');
    }
  }

  return (
    <Card title="New Hunt">
      <form className="adm-form" onSubmit={create}>
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Sunday night hunt" required />
        </Field>
        <Field label="Start cost, $">
          <input inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value.replace(/[^\d.]/g, ''))} placeholder="5000" required />
        </Field>
        <Field label="Berries for the closest guess">
          <input inputMode="numeric" value={prize} onChange={(e) => setPrize(e.target.value.replace(/\D/g, ''))} placeholder="0" disabled={!guessing} />
        </Field>
        <label className="adm-check">
          <input type="checkbox" checked={guessing} onChange={(e) => setGuessing(e.target.checked)} />
          Viewers can guess the final balance on the site. Guessing locks when the opening starts.
        </label>
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy}>
            Create the hunt
          </button>
        </div>
      </form>
      <Problem text={action.error} />
    </Card>
  );
}

/** What the editor owns and saves; the stage, the guesses and the winner are the server's. */
type Draft = { name: string; startBalance: number; bonuses: Bonus[] };

function Editor({ initial, onSaved, onDeleted }: { initial: Hunt; onSaved: (hunts: Hunt[]) => void; onDeleted: (hunts: Hunt[]) => void }) {
  const [draft, setDraft] = useState<Draft>({ name: initial.name, startBalance: initial.startBalance, bonuses: initial.bonuses });
  const [server, setServer] = useState(initial);
  const [start, setStart] = useState(String(initial.startBalance));
  const [saveError, setSaveError] = useState('');
  const action = useAction();
  const latest = useRef(draft);
  latest.current = draft;
  const payoutRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const path = `${API}/${initial.id}`;

  const took = (res: Answer) => {
    onSaved(res.hunts);
    if (res.hunt) setServer(res.hunt);
  };

  const saveState = useAutosave(draft, async (value) => {
    try {
      took(await api<Answer>(path, value));
      setSaveError('');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save.');
      throw err;
    }
  });

  // The stage is set at once and with everything typed so far, so "Finished" is judged on what is on screen.
  const setStage = (status: HuntStatus) => action.run(async () => took(await api<Answer>(path, { ...latest.current, status })));

  const hunt: Hunt = { ...server, ...draft };
  const s = huntStats(hunt);
  const rolled = s.current >= 0 && hunt.bonuses[s.current]?.id === server.upNext;

  // Chance picks which unopened bonus is next, and its payout field is ready to type in.
  const roll = () =>
    action.run(async () => {
      const res = await api<Answer>(`${path}/roll`, {});
      took(res);
      const el = res.hunt?.upNext ? payoutRefs.current[res.hunt.upNext] : null;
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  const change = (fn: (bonuses: Bonus[]) => Bonus[]) => setDraft((d) => ({ ...d, bonuses: fn(d.bonuses) }));
  const setBonus = (id: string, patch: Partial<Bonus>) => change((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const move = (i: number, by: number) =>
    change((list) => {
      const j = i + by;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  // Enter on a payout: on to the next bonus still waiting.
  const focusNext = (i: number) => {
    const next = draft.bonuses.find((b, j) => j > i && b.payout === null);
    const el = next ? payoutRefs.current[next.id] : null;
    if (el) {
      el.focus();
      el.select();
    } else (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <>
      <Card
        title={`#${server.number} ${draft.name || 'Untitled Hunt'}`}
        aside={
          <span className="adm-card-tools">
            <SaveStatus state={saveState} />
            <Pill tone={STAGE_TONE[server.status]}>{server.status}</Pill>
          </span>
        }
      >
        <div className="adm-form">
          <Field label="Name">
            <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} maxLength={60} />
          </Field>
          <Field label="Start cost, $">
            <input
              inputMode="decimal"
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                const n = num(e.target.value);
                if (n !== null) setDraft((d) => ({ ...d, startBalance: n }));
              }}
            />
          </Field>
          <div className="adm-field">
            <span>Stage</span>
            <Segmented label="Stage" value={server.status} options={STAGES} onChange={setStage} disabled={action.busy} />
          </div>
        </div>
        <Problem text={saveError || action.error} />

        <div className="adm-stats">
          <Stat label="Bonuses" value={s.opened ? `${s.opened} / ${s.count}` : String(s.count)} />
          <Stat label="Start Cost" value={money(hunt.startBalance)} />
          <Stat label="Winnings" value={money(s.totalWon)} tone="gold" />
          <Stat label="Profit or Loss" value={s.opened ? `${s.profit >= 0 ? '+' : '−'}${money(Math.abs(s.profit))}` : '–'} tone={s.opened ? (s.profit >= 0 ? 'up' : 'down') : undefined} />
          <Stat label="Break-Even" value={formatMult(s.breakEven)} />
          <Stat label="Live Break-Even" value={formatMult(s.liveBreakEven)} />
          <Stat label="Run Average" value={formatMult(s.average)} />
          <Stat label="Needed Per Bonus" value={money(s.avgRequired)} />
        </div>

        {(s.bestWin || s.luckyWin) && (
          <div className="hn-wins">
            <WinTile label="Best Win" bonus={s.bestWin} value={s.bestWin ? `${money(s.bestWin.payout)}, ${formatMult(bonusMultiplier(s.bestWin))}` : '–'} />
            <WinTile label="Lucky Win" bonus={s.luckyWin} value={s.luckyWin ? `${formatMult(bonusMultiplier(s.luckyWin))}, ${money(s.luckyWin.payout)}` : '–'} />
          </div>
        )}

        <p className="adm-quiet">
          {server.guessing
            ? `${count(server.guesses.length)} ${server.guesses.length === 1 ? 'guess' : 'guesses'} on the final balance, ${count(server.guessPrize)} Berries for the closest.`
            : 'No guessing on this hunt.'}
          {server.winner ? ` Closest: ${server.winner.name} (${money(server.winner.amount)})${server.winner.paid ? `, paid ${count(server.winner.paid)} Berries` : ''}.` : ''}
        </p>
      </Card>

      <AddBonus onAdd={(b) => change((list) => [...list, b])} />

      <Card
        title="Bonuses"
        aside={
          <span className="adm-card-tools">
            <span className="adm-quiet">
              {s.opened}/{s.count} opened, {money(s.totalBet)} in bets
            </span>
            {server.status === 'opening' && s.remaining > 1 && (
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy} title="Chance picks which unopened bonus you open next" onClick={roll}>
                {rolled ? 'Roll again' : 'Roll random'}
              </button>
            )}
          </span>
        }
      >
        {draft.bonuses.length === 0 ? (
          <p className="adm-quiet">No bonuses yet. Pick a slot above to add one.</p>
        ) : (
          <div className="hn-scroll">
            <ol className="hn-rows">
              <li className="hn-row hn-row--head" aria-hidden>
                <span>#</span>
                <span />
                <span>Slot</span>
                <span>Bet, $</span>
                <span>Payout, $</span>
                <span className="hn-x">Multi</span>
                <span />
              </li>
              {draft.bonuses.map((b, i) => (
                <BonusRow
                  key={b.id}
                  index={i}
                  bonus={b}
                  current={s.current === i}
                  rolled={rolled && s.current === i}
                  best={s.bestWin?.id === b.id}
                  lucky={s.luckyWin?.id === b.id}
                  last={i === draft.bonuses.length - 1}
                  inputRef={(el) => {
                    payoutRefs.current[b.id] = el;
                  }}
                  onChange={(patch) => setBonus(b.id, patch)}
                  onEnter={() => focusNext(i)}
                  onMove={(by) => move(i, by)}
                  onRemove={() => change((list) => list.filter((x) => x.id !== b.id))}
                />
              ))}
            </ol>
          </div>
        )}
      </Card>

      <Card title="Delete">
        <div className="adm-form-actions">
          <button
            type="button"
            className="adm-btn adm-btn--danger"
            disabled={action.busy}
            onClick={() =>
              window.confirm(`Delete "${server.name}" and its ${server.guesses.length} guesses? This cannot be undone.`) &&
              action.run(async () => onDeleted((await api<Answer>(`${path}/delete`, {})).hunts))
            }
          >
            Delete this hunt
          </button>
        </div>
      </Card>
    </>
  );
}

function WinTile({ label, bonus, value }: { label: string; bonus: Bonus | null; value: string }) {
  return (
    <div className="hn-win">
      <SlotThumb name={bonus?.game ?? ''} src={bonus?.image} />
      <span className="hn-win-text">
        <span>{label}</span>
        <b>{bonus?.game ?? '–'}</b>
      </span>
      <span className="hn-win-value">{value}</span>
    </div>
  );
}

/** The add row. The bet stays between bonuses: a hunt is usually bought at one size. */
function AddBonus({ onAdd }: { onAdd: (bonus: Bonus) => void }) {
  const [bet, setBet] = useState('');
  const [badge, setBadge] = useState('');
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [last, setLast] = useState('');

  const add = (slot: Slot) => {
    const size = num(bet);
    if (size === null || size <= 0) return setError(`Enter the bet size first, then pick ${slot.name} again.`);
    onAdd({
      id: newId(),
      game: slot.name.slice(0, 60),
      provider: slot.provider,
      image: slot.img ?? null,
      badge: (badge === 'custom' ? custom : badge).trim().slice(0, 24),
      bet: size,
      payout: null,
      note: note.trim(),
    });
    setError('');
    setNote('');
    setBadge('');
    setCustom('');
    setLast(slot.name);
  };

  return (
    <Card title="Add a Bonus" aside={last ? <span className="adm-ok">Added {last}</span> : null}>
      <div className="adm-form hn-add">
        <Field label="Bet size, $">
          <input inputMode="decimal" value={bet} onChange={(e) => setBet(e.target.value.replace(/[^\d.]/g, ''))} placeholder="2.00" />
        </Field>
        <Field label="Badge">
          <select value={badge} onChange={(e) => setBadge(e.target.value)}>
            <option value="">None</option>
            {HUNT_BADGES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </Field>
        {badge === 'custom' && (
          <Field label="Badge text">
            <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Retrigger" maxLength={24} />
          </Field>
        )}
        <Field label="Note (optional)">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
        </Field>
        <Field label="Slot: picking one adds it straight away" wide>
          <SlotPicker onPick={add} clearOnPick placeholder="Search slots to add one" ariaLabel="Slot to add" />
        </Field>
      </div>
      <Problem text={error} />
    </Card>
  );
}

type RowProps = {
  index: number;
  bonus: Bonus;
  current: boolean;
  /** A roll chose this bonus to be opened next. */
  rolled: boolean;
  best: boolean;
  lucky: boolean;
  last: boolean;
  inputRef: (el: HTMLInputElement | null) => void;
  onChange: (patch: Partial<Bonus>) => void;
  onEnter: () => void;
  onMove: (by: number) => void;
  onRemove: () => void;
};

function BonusRow({ index, bonus, current, rolled, best, lucky, last, inputRef, onChange, onEnter, onMove, onRemove }: RowProps) {
  const [bet, setBet] = useState(String(bonus.bet));
  const [payout, setPayout] = useState(bonus.payout === null ? '' : String(bonus.payout));
  const multi = bonusMultiplier(bonus);

  return (
    <li className="hn-row" data-current={current || undefined} data-waiting={bonus.payout === null || undefined}>
      <span className="hn-n">{index + 1}</span>
      <SlotThumb name={bonus.game} src={bonus.image} />
      <span className="hn-main">
        <span className="hn-game">
          <b>{bonus.game}</b>
          {current && (
            <span className="tagchip" data-tone="now">
              {rolled ? 'Rolled, Opening' : 'Opening'}
            </span>
          )}
          {bonus.badge && <span className="tagchip">{bonus.badge}</span>}
          {(best || lucky) && (
            <span className="tagchip" data-tone="gold">
              {best && lucky ? 'Best and Lucky' : best ? 'Best Win' : 'Lucky Win'}
            </span>
          )}
        </span>
        <i>{[bonus.provider, bonus.note].filter(Boolean).join(', ')}</i>
      </span>
      <input
        className="hn-num"
        value={bet}
        placeholder="Bet"
        aria-label={`${bonus.game} bet`}
        inputMode="decimal"
        onChange={(e) => {
          setBet(e.target.value);
          const n = num(e.target.value);
          if (n !== null) onChange({ bet: n });
        }}
      />
      <input
        className="hn-num"
        ref={inputRef}
        value={payout}
        placeholder="Payout"
        aria-label={`${bonus.game} payout`}
        inputMode="decimal"
        onChange={(e) => {
          const v = e.target.value;
          setPayout(v);
          if (v.trim() === '') onChange({ payout: null });
          else {
            const n = num(v);
            if (n !== null) onChange({ payout: n });
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      <span className="hn-x" data-none={multi === null || undefined} data-big={(multi !== null && multi >= 100) || undefined}>
        {formatMult(multi)}
      </span>
      <span className="hn-actions">
        <button type="button" aria-label="Move up" title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
          ↑
        </button>
        <button type="button" aria-label="Move down" title="Move down" disabled={last} onClick={() => onMove(1)}>
          ↓
        </button>
        <button type="button" data-remove aria-label={`Remove ${bonus.game}`} title="Remove" onClick={onRemove}>
          ×
        </button>
      </span>
    </li>
  );
}
