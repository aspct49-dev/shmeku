import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { OffOverlay } from '@/components/OffOverlay';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { FONT_VARIABLES } from '@/lib/fonts';
import { formatMoney } from '@/lib/format';
import { PRIZE_POOL, SITE } from '@/lib/site';

import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name} | ${formatMoney(PRIZE_POOL)} Monthly Roobet Leaderboard`, template: `%s | ${SITE.name}` },
  description: SITE.description,
  openGraph: { siteName: SITE.name, type: 'website', title: SITE.name, description: SITE.description },
};

export const viewport: Viewport = { themeColor: '#0e2942' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={FONT_VARIABLES}>
      <body>
        <OffOverlay>
          <SiteHeader />
        </OffOverlay>
        <main>{children}</main>
        <OffOverlay>
          <SiteFooter />
        </OffOverlay>
      </body>
    </html>
  );
}
