'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import { closestSlots, loadSlots, searchSlots, type Slot } from '@/lib/slots';

/**
 * Picking a slot from the catalogue, with its artwork.
 *
 * A combobox, because there are thousands of games: typing filters the list, and a
 * title that is not in the catalogue is still accepted as typed. A battle runs
 * live on stream; a field that refuses a real game because the catalogue is a
 * week old would be worse than no catalogue. When nothing holds what was typed
 * the list offers the titles closest to it, for a name that was misspelt.
 *
 * The list is drawn in a portal at a fixed position. The bracket scrolls
 * sideways inside a box that clips the other axis, so a list inside that box
 * would be cut off at the card's edge.
 */

type Props = {
  /** The text, when the form around it owns it. Leave out and the field keeps its own. */
  value?: string;
  onChange?: (text: string) => void;
  /** A slot was chosen: from the list, or typed and confirmed with Enter. */
  onPick?: (slot: Slot) => void;
  /** Escape, or leaving the field, without choosing. */
  onCancel?: () => void;
  /** Empty the field after a pick: for a field that adds something each time. */
  clearOnPick?: boolean;
  autoFocus?: boolean;
  required?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  /** The small field inside a bracket card. */
  compact?: boolean;
};

const MAX_RESULTS = 40;

export function SlotPicker({ value, onChange, onPick, onCancel, clearOnPick, autoFocus, required, placeholder = 'Search a slot', ariaLabel = 'Slot', compact }: Props) {
  const [inner, setInner] = useState('');
  const text = value !== undefined ? value : inner;

  const [catalogue, setCatalogue] = useState<Slot[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  /** An arrow key has moved the highlight since the text last changed. */
  const [armed, setArmed] = useState(false);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const setText = useCallback(
    (next: string) => {
      if (value === undefined) setInner(next);
      onChange?.(next);
    },
    [value, onChange],
  );

  // The catalogue is only worth fetching once someone opens a picker.
  const wake = useCallback(() => {
    setOpen(true);
    if (catalogue.length === 0) void loadSlots().then(setCatalogue);
  }, [catalogue.length]);

  const found = open ? searchSlots(catalogue, text, MAX_RESULTS) : [];
  // Nothing holds what was typed, so it may be misspelt: offer the closest titles.
  // None is highlighted until an arrow key says so, and Enter keeps the text as typed.
  const guessing = open && found.length === 0 && catalogue.length > 0;
  const results = guessing ? closestSlots(catalogue, text) : found;
  const at = guessing && !armed ? -1 : active;

  const place = useCallback(() => {
    const r = inputRef.current?.getBoundingClientRect();
    if (r) setBox({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 276), width: Math.max(r.width, 268) });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    // Capturing, so the list follows the field when the bracket itself is scrolled.
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  // Keep the highlighted row in view while arrowing through the list.
  useEffect(() => {
    if (open) listRef.current?.querySelector(`[data-index="${at}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [at, open]);

  function choose(slot: Slot) {
    setText(clearOnPick ? '' : slot.name);
    setOpen(false);
    onPick?.(slot);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return wake();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      // From no highlight, down is the first row and up the last.
      if (results.length) setActive(at < 0 ? (step > 0 ? 0 : results.length - 1) : (at + step + results.length) % results.length);
      setArmed(true);
    } else if (e.key === 'Enter' && open) {
      // Enter takes the highlighted game, or the text as typed when nothing matches.
      // With the list closed it is left alone, so it still submits the form around it.
      const typed = text.trim();
      if (results[at]) {
        e.preventDefault();
        choose(results[at]);
      } else if (typed && onPick) {
        e.preventDefault();
        choose({ name: typed, provider: '' });
      }
    } else if (e.key === 'Escape' && (open || onCancel)) {
      e.preventDefault();
      setOpen(false);
      onCancel?.();
    }
  }

  const list =
    open && box
      ? createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className="slotp-list"
            data-guess={guessing || undefined}
            style={{ top: box.top, left: box.left, width: box.width }}
            // Pressing inside the list (its scrollbar too) must not take focus from the field.
            onMouseDown={(e) => e.preventDefault()}
          >
            {(results.length === 0 || guessing) && (
              <li className="slotp-empty" role="presentation">
                {catalogue.length === 0
                  ? 'Loading the slot list.'
                  : results.length === 0
                    ? `No match. "${text.trim()}" is kept as typed.`
                    : 'Not in the list as typed. The closest:'}
              </li>
            )}
            {results.map((slot, i) => (
              <li
                key={`${slot.provider}:${slot.name}`}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={i === at}
                className="slotp-opt"
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(slot);
                }}
                // A guess is only highlighted by the arrow keys, so Enter never takes one by accident.
                onMouseEnter={() => !guessing && setActive(i)}
              >
                <SlotThumb name={slot.name} src={slot.img} />
                <span className="slotp-opt-text">
                  <b>{slot.name}</b>
                  <span>{slot.provider}</span>
                </span>
              </li>
            ))}
          </ul>,
          document.body,
        )
      : null;

  return (
    <span className="slotp" data-compact={compact || undefined}>
      <input
        ref={inputRef}
        className="slotp-in"
        value={text}
        placeholder={placeholder}
        aria-label={ariaLabel}
        maxLength={60}
        required={required}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && results[at] ? `${listId}-${at}` : undefined}
        onFocus={() => {
          setActive(0);
          setArmed(false);
          wake();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setArmed(false);
          wake();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          onCancel?.();
        }}
      />
      {list}
    </span>
  );
}

/**
 * A slot's picture, or its first letter when there is none or it will not load.
 * A plain <img>: the art sits on the casinos' own image hosts and is drawn at
 * thumbnail size, so there is nothing for an optimiser to do.
 */
export function SlotThumb({ name, src, className = '' }: { name: string; src?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return (
      <span className={`slot-art slot-art--blank ${className}`} aria-hidden>
        {name.trim().charAt(0).toUpperCase()}
        <b>{name}</b>
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- thumbnail from a casino's image host
    <img className={`slot-art ${className}`} src={src} alt="" width={40} height={40} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  );
}
