'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import { loadSlots, searchSlots, type Slot } from '@/lib/slots';

/**
 * Picking a Roobet slot, with its artwork.
 *
 * A combobox, because there are 3,746 games: typing filters the list, and a
 * title that is not in the catalogue is still accepted as typed. A battle runs
 * live on stream; a field that refuses a real game because the catalogue is a
 * week old would be worse than no catalogue.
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

  const results = open ? searchSlots(catalogue, text, MAX_RESULTS) : [];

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
    if (open) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  function choose(slot: Slot) {
    setText(clearOnPick ? '' : slot.name);
    setOpen(false);
    onPick?.(slot);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return wake();
      if (results.length) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (e.key === 'Enter' && open) {
      // Enter takes the highlighted game, or the text as typed when nothing matches.
      // With the list closed it is left alone, so it still submits the form around it.
      const typed = text.trim();
      if (results[active]) {
        e.preventDefault();
        choose(results[active]);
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
            style={{ top: box.top, left: box.left, width: box.width }}
            // Pressing inside the list (its scrollbar too) must not take focus from the field.
            onMouseDown={(e) => e.preventDefault()}
          >
            {results.length === 0 ? (
              <li className="slotp-empty" role="presentation">
                {catalogue.length === 0 ? 'Loading the Roobet catalogue.' : `No match. "${text.trim()}" is kept as typed.`}
              </li>
            ) : (
              results.map((slot, i) => (
                <li
                  key={`${slot.provider}:${slot.name}`}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  className="slotp-opt"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(slot);
                  }}
                  onMouseEnter={() => setActive(i)}
                >
                  <SlotThumb name={slot.name} src={slot.img} />
                  <span className="slotp-opt-text">
                    <b>{slot.name}</b>
                    <span>{slot.provider}</span>
                  </span>
                </li>
              ))
            )}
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
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        onFocus={() => {
          setActive(0);
          wake();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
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
 * A plain <img>: the art sits on Roobet's own image hosts and is drawn at
 * thumbnail size, so there is nothing for an optimiser to do.
 */
export function SlotThumb({ name, src, className = '' }: { name: string; src?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return (
      <span className={`slot-art slot-art--blank ${className}`} aria-hidden>
        {name.trim().charAt(0).toUpperCase()}
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- thumbnail from Roobet's image host
    <img className={`slot-art ${className}`} src={src} alt="" width={40} height={40} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  );
}
