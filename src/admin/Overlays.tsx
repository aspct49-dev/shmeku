'use client';

import { useEffect, useRef, useState } from 'react';

import { numberIn, OVERLAYS, type Overlay, type OverlayOption } from '@/components/overlay/catalog';
import { Card, Segmented } from './ui';

/**
 * Stream overlays: the links to add to OBS as Browser sources. For each one,
 * what it shows and when, its options, the address to paste, the size to type
 * in, and the overlay itself, live, scaled down onto a checkerboard so what is
 * transparent can be seen. The overlays are public pages (see
 * src/app/overlay), so there is no key in a link and nothing here is saved:
 * the options only build the address.
 */

/** A preview is never drawn taller than this; a tall overlay is scaled to fit. */
const PREVIEW_MAX_H = 430;

export function Overlays() {
  // The address is this site's, wherever the admin was opened.
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);

  return (
    <>
      <p className="adm-intro">
        An overlay is a page made to sit on top of the stream. Add it to OBS once and leave it in the scene: it appears when there is something
        to show and is completely empty the rest of the time. Each one re-reads the site every few seconds, so what you change in the admin is
        on stream moments later.
      </p>
      <p className="adm-intro">
        The links need no key. An overlay shows only what the public pages already show, so there is nothing secret in a link and nothing to
        keep private.
      </p>

      <Card title="Adding an Overlay in OBS">
        <ol className="ovs-steps">
          <li>
            In the <b>Sources</b> box, press <b>+</b> and choose <b>Browser</b>. Give it a name and press OK.
          </li>
          <li>
            Paste the overlay&apos;s link into <b>URL</b>.
          </li>
          <li>
            Type the overlay&apos;s <b>Width</b> and <b>Height</b> from this page, then press OK.
          </li>
          <li>
            Drag the source to where you want it on the scene. To make it bigger or smaller, drag its corner, or type a larger width and height
            in the same proportion: the overlay redraws itself sharp at any size.
          </li>
        </ol>
        <p className="adm-quiet ovs-gap">
          The page itself is see-through, so only the panels cover the game. If an overlay ever stays blank when it should not (OBS was opened
          while the site was unreachable, say), open the source&apos;s properties and press Refresh cache of current page.
        </p>
      </Card>

      {OVERLAYS.map((overlay) => (
        <OverlayCard key={overlay.id} overlay={overlay} origin={origin} />
      ))}
    </>
  );
}

function OverlayCard({ overlay, origin }: { overlay: Overlay; origin: string }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const set = (key: string, value: string) => setTyped((t) => ({ ...t, [key]: value }));

  // Only what differs from the default goes into the link.
  const query: Record<string, string> = {};
  for (const o of overlay.options) {
    const raw = typed[o.key] ?? '';
    if (o.kind === 'flag') {
      if (raw === '1') query[o.key] = '1';
    } else if (o.kind === 'choice') {
      if (raw && raw !== o.choices[0].value) query[o.key] = raw;
    } else if (!o.needs || typed[o.needs] === '1') {
      const n = numberIn({ [o.key]: raw }, o.key, o.fallback, o.min, o.max);
      if (n !== o.fallback) query[o.key] = String(n);
    }
  }
  const search = new URLSearchParams(query).toString();
  const path = overlay.path + (search ? `?${search}` : '');
  const size = overlay.size(query);

  return (
    <Card title={overlay.name}>
      {/* A full-scene overlay gets the whole width of the card for its preview. */}
      <div className="ovs-card" data-wide={size.w > 1200 || undefined}>
        <div className="ovs-facts">
          <p>{overlay.shows}</p>
          <p className="adm-quiet">{overlay.appears}</p>

          <div>
            <span className="ovs-label">Link for the Browser Source</span>
            <div className="ovs-url">
              <code>{origin + path}</code>
              <CopyButton text={origin + path} disabled={!origin} />
            </div>
          </div>

          <dl className="ovs-size">
            <div>
              <dt>Width</dt>
              <dd>{size.w}</dd>
            </div>
            <div>
              <dt>Height</dt>
              <dd>{size.h}</dd>
            </div>
          </dl>

          {overlay.options.length > 0 && (
            <div className="ovs-options">
              <span className="ovs-label">Options</span>
              {overlay.options.map((o) => (
                <OptionField key={o.key} option={o} value={typed[o.key] ?? ''} off={o.kind === 'number' && Boolean(o.needs) && typed[o.needs ?? ''] !== '1'} onChange={(v) => set(o.key, v)} />
              ))}
            </div>
          )}
          {overlay.note && <p className="adm-quiet">{overlay.note}</p>}
        </div>

        <Preview src={path} title={`${overlay.name} overlay, live`} w={size.w} h={size.h} />
      </div>
    </Card>
  );
}

function OptionField({ option: o, value, off, onChange }: { option: OverlayOption; value: string; off: boolean; onChange: (value: string) => void }) {
  if (o.kind === 'flag')
    return (
      <label className="adm-check">
        <input type="checkbox" checked={value === '1'} onChange={(e) => onChange(e.target.checked ? '1' : '')} />
        {o.label}
      </label>
    );
  if (o.kind === 'choice')
    return (
      <div className="ovs-option">
        <span>{o.label}</span>
        <Segmented label={o.label} value={value || o.choices[0].value} options={o.choices} onChange={onChange} />
      </div>
    );
  return (
    <label className="ovs-option" data-off={off || undefined}>
      <span>
        {o.label} ({o.min} to {o.max})
      </span>
      <input
        className="ovs-num"
        type="number"
        inputMode="numeric"
        min={o.min}
        max={o.max}
        step={1}
        value={value}
        placeholder={String(o.fallback)}
        disabled={off}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
      />
    </label>
  );
}

function CopyButton({ text, disabled }: { text: string; disabled: boolean }) {
  const [said, setSaid] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      // No clipboard permission (an http address, an old browser): copy through a field instead.
      const field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      try {
        done = document.execCommand('copy');
      } catch {
        done = false;
      }
      field.remove();
    }
    setSaid(done ? 'Copied' : 'Select the link and copy it');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(''), 2200);
  }

  return (
    <>
      <button type="button" className="adm-btn adm-btn--go" disabled={disabled} onClick={copy}>
        Copy
      </button>
      <span className="ovs-said" role="status">
        {said}
      </span>
    </>
  );
}

/**
 * The overlay itself in a frame of its real size, scaled down to fit the card,
 * the way OBS shows a browser source. Says so when the overlay is empty, which
 * on a checkerboard would otherwise look broken.
 */
function Preview({ src, title, w, h }: { src: string; title: string; w: number; h: number }) {
  const room = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    const el = room.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / w, PREVIEW_MAX_H / h));
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [w, h]);

  useEffect(() => {
    const look = () => {
      try {
        const doc = frame.current?.contentDocument;
        // Until the overlay's own page is in the frame there is nothing to judge: a frame starts as a blank page.
        const loaded = Boolean(doc && doc.readyState === 'complete' && doc.location.pathname.startsWith('/overlay'));
        setEmpty(loaded && !doc?.querySelector('.ov'));
      } catch {
        setEmpty(false);
      }
    };
    const id = setInterval(look, 1500);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="ovs-preview" ref={room}>
      <div className="ovs-stage" style={{ width: Math.round(w * scale), height: Math.round(h * scale) }}>
        {/* Keyed on the address: a new frame for each, so an option changed before a frame further down the page has loaded is not lost, and the browser's Back button is left alone. */}
        {scale > 0 && <iframe key={src} ref={frame} src={src} title={title} width={w} height={h} tabIndex={-1} loading="lazy" style={{ transform: `scale(${scale})` }} />}
        {empty && <span className="ovs-empty">Nothing to show right now, so the overlay is empty</span>}
      </div>
      <p className="adm-quiet">
        Live preview at {Math.round(scale * 100)}% of {w} by {h}. The checkerboard is where the stream shows through.
      </p>
    </div>
  );
}
