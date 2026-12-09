'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { api, errorText } from '@/components/client';

/** What every admin section shares: loading a list, running an action, small parts. */

/** Load `path` once, and again whenever `reload` is called. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      setData(await api<T>(path));
      setError('');
    } catch (err) {
      setError(errorText(err));
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, error, reload };
}

/**
 * Run one change at a time and keep what it said. `run` resolves true when the
 * change went through, so a form knows whether to clear itself.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, run };
}

export const Problem = ({ text }: { text: string }) =>
  text ? (
    <p className="adm-error" role="alert">
      {text}
    </p>
  ) : null;

export const Loading = () => <p className="adm-quiet">Loading.</p>;

export function Card({ title, children, aside }: { title?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="adm-card">
      {(title || aside) && (
        <header className="adm-card-head">
          {title && <h2>{title}</h2>}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`adm-field${wide ? ' adm-field--wide' : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** "6 Dec, 14:05" from unix seconds or milliseconds. */
export function when(time: number | null): string {
  if (!time) return '';
  const ms = time < 1e11 ? time * 1000 : time;
  return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const count = (n: number) => n.toLocaleString('en-US');

/* --------------------------------------------------------------- autosave */

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

/**
 * Saves `value` with `save(value)` 700 ms after the last change, and on leaving
 * the section. Changes made while a save runs are saved right after it.
 * `unsaved`, when given, says whether a new value holds anything to save: a
 * value that only took in what the server already has is not a change.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, delay = 700, unsaved?: (value: T) => boolean): SaveState {
  const [state, setState] = useState<SaveState>('saved');
  const first = useRef(true);
  const latest = useRef(value);
  const saveRef = useRef(save);
  saveRef.current = save;
  const unsavedRef = useRef(unsaved);
  unsavedRef.current = unsaved;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setState('saving');
    try {
      await saveRef.current(latest.current);
      setState('saved');
    } catch {
      setState('error');
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void flush();
      }
    }
  }, []);

  useEffect(() => {
    latest.current = value;
    if (first.current) {
      first.current = false;
      return;
    }
    if (unsavedRef.current && !unsavedRef.current(value)) {
      // Nothing to send: drop a save that was waiting, unless one is running and will report for itself.
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!running.current) setState((s) => (s === 'pending' ? 'saved' : s));
      return;
    }
    setState('pending');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), delay);
  }, [value, delay, flush]);

  // Leaving with a change still waiting: save it now.
  useEffect(
    () => () => {
      if (timer.current) void flush();
    },
    [flush],
  );

  return state;
}

const SAVE_WORDS: Record<SaveState, string> = { saved: 'Saved', pending: 'Unsaved changes', saving: 'Saving', error: 'Not saved' };

export const SaveStatus = ({ state }: { state: SaveState }) => (
  <span className="adm-save" data-state={state} role="status">
    {SAVE_WORDS[state]}
  </span>
);

/* ------------------------------------------------------------ small parts */

export const Pill = ({ tone, children }: { tone: 'off' | 'live' | 'ok'; children: ReactNode }) => (
  <span className="adm-pill" data-tone={tone}>
    {children}
  </span>
);

export const Stat = ({ label, value, tone }: { label: string; value: string; tone?: 'gold' | 'up' | 'down' }) => (
  <div className="adm-stat" data-tone={tone}>
    <span>{label}</span>
    <b>{value}</b>
  </div>
);

/** One choice out of a few, as a row of buttons. */
export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="adm-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
