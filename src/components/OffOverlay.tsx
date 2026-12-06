'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * The site's header and footer, everywhere except /overlay/*: an overlay is a
 * picture laid over the stream in OBS, and must be nothing but itself.
 */
export function OffOverlay({ children }: { children: ReactNode }) {
  return usePathname().startsWith('/overlay') ? null : <>{children}</>;
}
