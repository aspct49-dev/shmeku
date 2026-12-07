import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { OffOverlay } from '@/components/OffOverlay';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { FONT_VARIABLES } from '@/lib/fonts';
import { formatMoney } from '@/lib/format';
import { inSeason, seasonAt } from '@/lib/season';
import { PRIZE_POOL, SITE } from '@/lib/site';

import './globals.css';

// The share picture is dressed for the season like the rest: /og.jpg, or
// /og-christmas.jpg at Christmas. Both are the hero's scene with the wordmark
// and the site's address, 1200 by 630.
export function generateMetadata(): Metadata {
  const picture = {
    url: `/${inSeason('og', seasonAt())}.jpg`,
    width: 1200,
    height: 630,
    alt: `${SITE.name}: a pirate ship at sea under the ${SITE.name} name`,
  };
  return {
    metadataBase: new URL(SITE.url),
    title: { default: `${SITE.name} | ${formatMoney(PRIZE_POOL)} Monthly Roobet Leaderboard`, template: `%s | ${SITE.name}` },
    description: SITE.description,
    openGraph: { siteName: SITE.name, type: 'website', title: SITE.name, description: SITE.description, images: [picture] },
    twitter: { card: 'summary_large_image', title: SITE.name, description: SITE.description, images: [picture] },
  };
}

export const viewport: Viewport = { themeColor: '#0e2942' };

// The season is read when a page is rendered, so a page that is otherwise
// built once is rebuilt every hour: it changes clothes within the hour of the
// season turning, without a deploy.
export const revalidate = 3600;

export default function RootLayout({ children }: { children: ReactNode }) {
  // The season dresses the emblem here and, through data-season, whatever the stylesheets paint.
  const season = seasonAt();
  return (
    <html lang="en" className={FONT_VARIABLES} data-season={season ?? undefined}>
      <body>
        <OffOverlay>
          <SiteHeader season={season} />
        </OffOverlay>
        <main>{children}</main>
        <OffOverlay>
          <SiteFooter season={season} />
        </OffOverlay>
      </body>
    </html>
  );
}
