'use client';

import { useEffect, useState } from 'react';

/**
 * Time left until the month closes, as one line: "24 days 08 hours 53 minutes 33 seconds".
 *
 * Renders dashes until mounted: the server's clock and the visitor's do not
 * agree to the second, and a hydration mismatch on the most-watched number on
 * the page is not worth the millisecond it would save.
 */
export function Countdown({ endsAt }: { endsAt: string }) {
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const target = new Date(endsAt).getTime();
    const tick = () => setLeft(Math.max(0, target - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  const s = Math.floor((left ?? 0) / 1000);
  const cells: [number, string][] = [
    [Math.floor(s / 86400), 'days'],
    [Math.floor(s / 3600) % 24, 'hours'],
    [Math.floor(s / 60) % 60, 'minutes'],
    [s % 60, 'seconds'],
  ];

  return (
    <span className="countdown" role="timer">
      {cells.map(([value, label]) => (
        <span className="countdown-cell" key={label}>
          <b>{left === null ? '--' : String(value).padStart(2, '0')}</b>
          <span>{label}</span>
        </span>
      ))}
    </span>
  );
}
