import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Ticker } from '@/components/overlay/Ticker';

import './overlay.css';

/**
 * /overlay/*: pages a streamer adds to OBS as Browser sources. Each is nothing
 * but the overlay on a transparent page (the root layout already leaves the
 * site's header and footer out here), kept current by the ticker. They show
 * only what the public pages show, so they take no key.
 */
export const metadata: Metadata = { title: 'Stream Overlay', robots: { index: false, follow: false } };

export default function OverlayLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Ticker seconds={4} />
      {children}
    </>
  );
}
