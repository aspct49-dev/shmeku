'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import { SlotPicker, SlotThumb } from '@/components/SlotPicker';
import { berriesPaidTo, findLine, paidCount, rollPath, squareMissed, squareMultiplier, squareWaiting, nextSquare, type Bingo as Game, type BingoSquare, type BingoStatus } from '@/lib/bingo';
import { formatMult } from '@/lib/bracket';
import { formatMoney } from '@/lib/format';
import { Card, count, Field, Loading, Pill, Problem, Stat, useAction, useLoad, when } from './ui';

/**
 * Slot bingo. Open one and viewers enter with `!bingo <slot>` in chat or on the
 * Bingo page. Draw nine of them onto the board, then run the game from the
 * board itself: play a square's slot, type what the bonus paid and save. A
 * bonus that reaches the target makes the square paid; one that misses hands
 * the square to someone new from the pool. Three paid squares in a line ends
 * it. The section looks again every five seconds, so entries from chat show up
 * on their own.
 */

type Answer = { bingo?: Game; bingos: Game[] };
type Send = (route: string, body?: unknown) => Promise<boolean>;

const API = '/api/admin/bingo';
const STATUS: Record<BingoStatus, { tone: 'off' | 'live' | 'ok'; label: string }> = {
  open: { tone: 'live', label: 'Taking entries' },
  live: { tone: 'live', label: 'Live' },
  complete: { tone: 'ok', label: 'Finished' },
};
const money = (n: number) => formatMoney(n, { cents: !Number.isInteger(n) });
const digits = (v: string) => v.replace(/[^\d.]/g, '');
const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const lineNames = (g: Game) => (g.line ?? []).map((i) => g.squares[i]?.player?.name ?? '').filter(Boolean);

export function Bingo() {
  const { data, setData, error } = useLoad<Answer>(API);
  const [pick, setPick] = useState<string | null>(null);
  // The bet usually stays the same from one square to the next, so it outlives them all.
  const [bet, setBet] = useState('');
  // Counts the answers to changes made here, so a slower refresh never puts an older board back.
  const stamp = useRef(0);

  const adopt = useCallback(
    (res: Answer) => {
      stamp.current += 1;
      setData({ bingos: res.bingos });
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
  const list = data.bingos;
  const running = list.find((g) => g.status !== 'complete') ?? null;
  const game = list.find((g) => g.id === pick) ?? running ?? list[0] ?? null;

  return (
    <>
      <p className="adm-intro">
        Viewers enter with <b>!bingo</b> and a slot in chat, or on the Bingo page. Draw nine of them onto the board, play each square&apos;s
        slot and type what the bonus paid. A bonus that reaches the target makes the square paid; one that misses hands the square to someone
        new from the pool, and the player it replaced may enter again. Three paid squares in a row, a column or a diagonal is bingo.
      </p>

      <NewBingo
        running={running}
        onCreated={(res) => {
          adopt(res);
          setPick(res.bingo?.id ?? null);
        }}
      />

      {list.length > 0 && (
        <Card title="Bingos">
          <ul className="adm-list">
            {list.map((g) => (
              <li key={g.id}>
                <button type="button" aria-current={g.id === game?.id || undefined} onClick={() => setPick(g.id)}>
                  <b>
                    #{g.number} {g.name}
                  </b>
                  <span>
                    {g.squares.length ? `${paidCount(g.squares)} of 9 squares paid` : 'No board yet'}, {count(g.entered)} entered
                    {g.line ? `, won by ${listed(lineNames(g))}` : g.status === 'complete' ? ', no line' : ''}
                  </span>
                  <Pill tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Pill>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {game ? (
        <Runner key={game.id} game={game} bet={bet} setBet={setBet} adopt={adopt} onDeleted={() => setPick(null)} />
      ) : (
        <p className="adm-quiet">No bingo yet. Open the first one above.</p>
      )}
    </>
  );
}

/* ------------------------------------------------------------- the details */

type Details = { name: string; squarePrize: string; linePrize: string; squareBerries: string; lineBerries: string; target: string };

const BLANK: Details = { name: '', squarePrize: '', linePrize: '', squareBerries: '', lineBerries: '', target: '1' };
const detailsOf = (g: Game): Details => ({
  name: g.name,
  squarePrize: g.squarePrize,
  linePrize: g.linePrize,
  squareBerries: g.squareBerries ? String(g.squareBerries) : '',
  lineBerries: g.lineBerries ? String(g.lineBerries) : '',
  target: String(g.target),
});
const toBody = (d: Details) => ({ ...d, squareBerries: Number(d.squareBerries) || 0, lineBerries: Number(d.lineBerries) || 0 });

function DetailFields({ value, onChange }: { value: Details; onChange: (next: Details) => void }) {
  const set = (patch: Partial<Details>) => onChange({ ...value, ...patch });
  return (
    <>
      <Field label="Name">
        <input value={value.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="Friday night bingo" required />
      </Field>
      <Field label="Target multiplier a bonus must reach">
        <input inputMode="decimal" value={value.target} onChange={(e) => set({ target: digits(e.target.value) })} placeholder="1" />
      </Field>
      <Field label="Prize for a paid square (shown on the site)">
        <input value={value.squarePrize} onChange={(e) => set({ squarePrize: e.target.value })} maxLength={60} placeholder="$10" />
      </Field>
      <Field label="Prize for three in a row (shown on the site)">
        <input value={value.linePrize} onChange={(e) => set({ linePrize: e.target.value })} maxLength={60} placeholder="$100 each" />
      </Field>
      <Field label="Berries the site pays for a paid square">
        <input inputMode="numeric" value={value.squareBerries} onChange={(e) => set({ squareBerries: e.target.value.replace(/\D/g, '') })} placeholder="0" />
      </Field>
      <Field label="Berries the site pays each player on the line">
        <input inputMode="numeric" value={value.lineBerries} onChange={(e) => set({ lineBerries: e.target.value.replace(/\D/g, '') })} placeholder="0" />
      </Field>
    </>
  );
}

function NewBingo({ running, onCreated }: { running: Game | null; onCreated: (res: Answer) => void }) {
  const action = useAction();
  const [details, setDetails] = useState(BLANK);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (await action.run(async () => onCreated(await api<Answer>(API, toBody(details))))) setDetails(BLANK);
  }

  return (
    <Card title="New Bingo">
      <form className="adm-form" onSubmit={create}>
        <DetailFields value={details} onChange={setDetails} />
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn adm-btn--go" disabled={action.busy || running !== null}>
            Open the bingo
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

/* ---------------------------------------------------------------- one bingo */

/**
 * A roll, played out on this board the way the stream widget plays it: a light
 * goes round the squares, slows, and stops on the one chance chose. `lit` is
 * the square it is on, and `rolling` is true until it has stopped, so the board
 * can hold "Up Next" back until then. It plays for a roll made while this page
 * is open (yours, or another admin's seen at the next refresh), never for one
 * that was already there when the page opened.
 */
function useRoll(game: Game): { lit: number | null; rolling: boolean } {
  const [lit, setLit] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const rolledAt = game.rolledAt ?? null;
  const chosen = game.upNext ?? null;
  const toPlay = game.squares.filter(squareWaiting).length;
  const seen = useRef(rolledAt);

  useEffect(() => {
    if (rolledAt === seen.current) return;
    seen.current = rolledAt;
    // One square waiting is no roll, and someone who asked for less motion is simply told.
    if (rolledAt === null || chosen === null || toPlay < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const path = rollPath(chosen, rolledAt);
    const stop = () => {
      setLit(null);
      setRolling(false);
    };
    setRolling(true);
    const timers = path.map((p) => window.setTimeout(() => setLit(p.index), p.at));
    timers.push(window.setTimeout(stop, path[path.length - 1].at + 900));
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      stop();
    };
  }, [rolledAt, chosen, toPlay]);

  return { lit, rolling };
}

function Runner({ game, bet, setBet, adopt, onDeleted }: { game: Game; bet: string; setBet: (v: string) => void; adopt: (res: Answer) => void; onDeleted: () => void }) {
  const action = useAction();
  const path = `${API}/${game.id}`;
  const send: Send = (route, body = {}) => action.run(async () => adopt(await api<Answer>(route ? `${path}/${route}` : path, body)));

  const live = game.status === 'live';
  const waiting = game.pool.length;
  const line = findLine(game.squares);
  const next = live ? nextSquare(game.squares, game.upNext) : null;
  const toPlay = live ? game.squares.filter(squareWaiting).length : 0;
  const rolled = next !== null && game.upNext === next.index;
  const show = useRoll(game);
  const toFill = game.squares.filter((s) => !s.player || squareMissed(s)).length;
  const untouched = game.squares.every((s) => !s.paid && s.payout === null && s.replaced.length === 0 && (s.paidOut?.length ?? 0) === 0);
  const winners = lineNames(game);

  return (
    <>
      <Card
        title={`#${game.number} ${game.name}`}
        aside={
          <span className="adm-card-tools">
            <Pill tone={STATUS[game.status].tone}>{STATUS[game.status].label}</Pill>
            {game.status !== 'complete' && untouched && (
              <button type="button" className={`adm-btn${live ? '' : ' adm-btn--go'}`} disabled={action.busy || (waiting === 0 && !live)} onClick={() => send('draw')}>
                {live ? 'Draw the board again' : 'Draw the board'}
              </button>
            )}
            {live && toFill > 0 && (
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy || waiting === 0} title={waiting === 0 ? 'Nobody is waiting for a square' : undefined} onClick={() => send('fill')}>
                Fill empty squares
              </button>
            )}
            {live && !line && toPlay > 0 && (
              <button type="button" className="adm-btn adm-btn--go" disabled={action.busy || show.rolling} title="Chance picks a different waiting square to play next" onClick={() => send('roll')}>
                {rolled ? 'Roll again' : 'Roll random'}
              </button>
            )}
            {game.status !== 'complete' && (
              <button
                type="button"
                className={`adm-btn${line ? ' adm-btn--go' : ''}`}
                disabled={action.busy}
                onClick={() => (line || window.confirm(`End "${game.name}" with no winning line?`)) && send('finish')}
              >
                {line ? 'Finish with the line' : 'End without a line'}
              </button>
            )}
            {game.status === 'complete' && (
              <button type="button" className="adm-btn" disabled={action.busy} onClick={() => send('reopen')}>
                Reopen
              </button>
            )}
          </span>
        }
      >
        <div className="adm-stats">
          <Stat label="Entered" value={count(game.entered)} />
          <Stat label="Waiting for a Square" value={count(waiting)} />
          <Stat label="Squares Paid" value={game.squares.length ? `${paidCount(game.squares)} / 9` : '–'} tone={line ? 'gold' : undefined} />
          <Stat label="A Bonus Needs" value={formatMult(game.target)} />
        </div>
        <p className="adm-quiet">
          {game.status === 'open' && (waiting ? `${count(waiting)} waiting. Draw the board when you are ready: nine are picked at random, the rest stay in the pool.` : 'Nobody has entered yet. Entries show here as chat sends them.')}
          {live &&
            (show.rolling
              ? 'Rolling for the next square.'
              : next
                ? `${rolled ? 'The roll chose' : 'Up next:'} square ${next.index + 1}, ${next.player?.name} on ${next.player?.slot}.`
                : 'No square is waiting to be played.')}
          {game.status === 'complete' && (winners.length ? `Bingo: ${listed(winners)} completed the line.` : 'Ended without a line.')}
          {game.status === 'complete' && game.completedAt ? ` Finished ${when(game.completedAt)}.` : ''}
          {(game.linePaidOut?.length ?? 0) > 0 && ` Line Berries sent: ${listed((game.linePaidOut ?? []).map((p) => `${count(p.berries)} to ${p.name}`))}.`}
        </p>
        <Problem text={action.error} />
      </Card>

      {game.squares.length > 0 && (
        <Card
          title="Board"
          aside={
            <label className="adm-inline bg-bet">
              Bet, in dollars
              <input inputMode="decimal" value={bet} onChange={(e) => setBet(digits(e.target.value))} placeholder="2" aria-label="Bet for the next bonus, in dollars" />
            </label>
          }
        >
          <p className="adm-quiet">
            Type what each bonus paid and save it. The bet above is used for every square until you change it. A miss is replaced from the pool
            straight away; if nobody is waiting, the square keeps showing the miss until you replace it. Chance picks the square to play
            next, by itself after every result: a light goes round the board here and on the stream widget and lands on it, and the bot says
            who is up. Press Roll again for a different one.
          </p>
          <ol className="bg-board">
            {game.squares.map((s) => (
              <Square
                // A new holder is a new square to play: the payout typed for the last one must not stay.
                key={`${s.index}:${s.player?.name ?? ''}:${s.replaced.length}`}
                game={game}
                square={s}
                bet={bet}
                busy={action.busy}
                send={send}
                isNext={!show.rolling && next?.index === s.index}
                lit={show.lit === s.index}
                onLine={(game.line ?? line ?? []).includes(s.index)}
              />
            ))}
          </ol>
        </Card>
      )}

      <Card title={`Waiting for a Square (${count(waiting)})`}>
        {waiting === 0 ? (
          <p className="adm-quiet">
            {game.status === 'complete' ? 'Nobody was left waiting.' : 'Nobody is waiting. Entries show here as chat sends them, or add one yourself below.'}
          </p>
        ) : (
          <ol className="cl-rows bg-pool">
            {game.pool.map((e, i) => (
              <li key={e.name.toLowerCase()} className="cl-row">
                <span className="hn-n">{i + 1}</span>
                <SlotThumb name={e.slot} src={e.image} />
                <span className="hn-main">
                  <span className="hn-game">
                    <b>{e.name}</b>
                  </span>
                  <i>{[e.slot, e.provider, when(e.at)].filter(Boolean).join(', ')}</i>
                </span>
                <span className="cl-actions">
                  <button type="button" className="adm-btn" disabled={action.busy} aria-label={`Remove ${e.name} from the pool`} onClick={() => send('remove', { name: e.name })}>
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
        {game.status !== 'complete' && <AddEntry busy={action.busy} send={send} />}
      </Card>

      <Settings game={game} busy={action.busy} send={send} />

      <Card title="Delete">
        <div className="adm-form-actions">
          <button
            type="button"
            className="adm-btn adm-btn--danger"
            disabled={action.busy}
            onClick={async () => {
              if (!window.confirm(`Delete "${game.name}"? It goes from the site and this list, and cannot be brought back. Berries already paid stay paid.`)) return;
              if (await send('delete')) onDeleted();
            }}
          >
            Delete this bingo
          </button>
        </div>
      </Card>
    </>
  );
}

function Square({ game, square: s, bet, busy, send, isNext, lit, onLine }: { game: Game; square: BingoSquare; bet: string; busy: boolean; send: Send; isNext: boolean; lit: boolean; onLine: boolean }) {
  const [payout, setPayout] = useState('');
  const live = game.status === 'live';
  const nobodyWaiting = game.pool.length === 0;
  const holder = s.player;
  const missed = squareMissed(s);
  const state = !holder ? 'empty' : s.paid ? 'paid' : missed ? 'missed' : isNext ? 'next' : 'waiting';
  const typed = Number(bet) > 0 && payout !== '' ? Number(payout) / Number(bet) : null;
  const sent = holder ? berriesPaidTo(s.paidOut, holder.name) : 0;
  const body = { square: s.index };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (await send('result', { ...body, bet, payout })) setPayout('');
  }

  return (
    <li className="bg-sq" data-state={state} data-line={onLine || undefined} data-lit={lit || undefined}>
      <div className="bg-sq-head">
        <span className="bg-sq-n">{s.index + 1}</span>
        {state === 'paid' && <Pill tone="ok">{onLine ? 'Paid, on the line' : 'Paid'}</Pill>}
        {state === 'missed' && <Pill tone="off">Missed</Pill>}
        {state === 'next' && live && <Pill tone="live">Up Next</Pill>}
        {state === 'empty' && <Pill tone="off">Empty</Pill>}
      </div>

      {holder ? (
        <div className="bg-sq-who">
          <SlotThumb name={holder.slot} src={holder.image} />
          <span className="hn-main">
            <span className="hn-game">
              <b>{holder.name}</b>
            </span>
            <i>{[holder.slot, holder.provider].filter(Boolean).join(', ')}</i>
          </span>
        </div>
      ) : (
        <p className="adm-quiet">Nobody holds this square.</p>
      )}

      {s.replaced.length > 0 && <p className="bg-sq-note">Before: {s.replaced.join(', ')}</p>}

      {s.paid && s.bet !== null && s.payout !== null && (
        <p className="bg-sq-result" data-tone="paid">
          {formatMult(squareMultiplier(s))}, {money(s.payout)} on a {money(s.bet)} bet
          {sent > 0 && <span>{count(sent)} Berries sent</span>}
        </p>
      )}
      {missed && s.bet !== null && s.payout !== null && (
        <p className="bg-sq-result">
          {formatMult(squareMultiplier(s))}, needed {formatMult(game.target)}
          <span>Nobody was waiting to take it.</span>
        </p>
      )}

      {live && squareWaiting(s) && (
        <form className="bg-sq-form" onSubmit={save}>
          <label className="adm-field">
            <span>{typed !== null ? `What it paid (${formatMult(typed)})` : 'What it paid, in dollars'}</span>
            <input inputMode="decimal" value={payout} onChange={(e) => setPayout(digits(e.target.value))} placeholder="0" aria-label={`What ${holder?.name}'s bonus paid, in dollars`} required />
          </label>
          <button type="submit" className="adm-btn adm-btn--go" disabled={busy}>
            Save
          </button>
        </form>
      )}

      {live && squareWaiting(s) && s.lastMiss && (
        <p className="bg-sq-note">
          {s.lastMiss.player.name} missed here at {formatMult(s.lastMiss.payout / s.lastMiss.bet)}.
        </p>
      )}

      {live && (
        <div className="bg-sq-tools">
          {(s.paid || missed) && (
            <button type="button" className="adm-btn" disabled={busy} onClick={() => send('undo', body)}>
              Undo
            </button>
          )}
          {squareWaiting(s) && s.lastMiss && (
            <button type="button" className="adm-btn" disabled={busy} title={`Puts ${s.lastMiss.player.name} back on this square`} onClick={() => send('undo', body)}>
              Undo the miss
            </button>
          )}
          {!s.paid && (
            <button type="button" className="adm-btn" disabled={busy || nobodyWaiting} title={nobodyWaiting ? 'Nobody is waiting for a square' : undefined} onClick={() => send('replace', body)}>
              {holder ? 'Replace' : 'Fill from the pool'}
            </button>
          )}
          {holder && !s.paid && (
            <button type="button" className="adm-btn" disabled={busy} onClick={() => send('clear', body)}>
              Clear
            </button>
          )}
        </div>
      )}
    </li>
  );
}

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
        <span>Slot</span>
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

/** The name, prizes and target. Typed here and saved with the button, so a refresh never changes a field mid-word. */
function Settings({ game, busy, send }: { game: Game; busy: boolean; send: Send }) {
  const [details, setDetails] = useState(() => detailsOf(game));
  const [saved, setSaved] = useState(false);
  const stored = JSON.stringify(detailsOf(game));
  const changed = JSON.stringify(details) !== stored;

  // After a save, show what the server kept (an empty target becomes 1, a name loses its extra spaces).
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
          onChange={(next) => {
            setDetails(next);
            setSaved(false);
          }}
        />
        <div className="adm-form-actions">
          <button type="submit" className="adm-btn" disabled={busy || !changed}>
            Save the details
          </button>
          <span className="adm-quiet">A new target or prize counts from the next bonus on. Squares already played keep their result.</span>
        </div>
      </form>
    </Card>
  );
}
