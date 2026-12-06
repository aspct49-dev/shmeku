'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Keeps an overlay current: every few seconds the page is re-read from the
 * server and only what changed is redrawn, so nothing flickers.
 *
 * OBS leaves the page open for hours, so this must survive the server going
 * away. A refresh that cannot reach the server makes Next fall back to loading
 * the address afresh, which would leave OBS on a dead error page with no
 * script left to recover. So each tick first asks /overlay/ping; no answer
 * means the picture on screen stays as it is and the next tick asks again.
 * One timer, one request at a time, nothing kept between ticks.
 */
export function Ticker({ seconds = 4 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;
    let busy = false;

    async function tick() {
      if (busy || stopped) return;
      busy = true;
      const abort = new AbortController();
      const giveUp = setTimeout(() => abort.abort(), 5000);
      try {
        const res = await fetch('/overlay/ping', { cache: 'no-store', signal: abort.signal });
        if (res.ok && !stopped) router.refresh();
      } catch {
        // The server is away or restarting: keep what is showing and try again.
      } finally {
        clearTimeout(giveUp);
        busy = false;
      }
    }

    // Shown again after its scene was hidden: catch up at once.
    const onShow = () => {
      if (document.visibilityState === 'visible') void tick();
    };

    const id = setInterval(() => void tick(), seconds * 1000);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [router, seconds]);

  return null;
}
