'use client';

import { useEffect } from 'react';

/**
 * An overlay whose page failed to render shows nothing rather than an error
 * over the stream, and keeps trying: the layout's ticker goes on re-reading
 * the page, and this clears the failure every few seconds so the next good
 * read is drawn.
 */
export default function OverlayError({ reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    const id = setInterval(reset, 5000);
    return () => clearInterval(id);
  }, [reset]);
  return null;
}
