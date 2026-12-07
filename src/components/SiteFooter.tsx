import Link from 'next/link';

import { inSeason, type Season } from '@/lib/season';
import { ROOBET, SITE } from '@/lib/site';
import { Art } from './art';
import { CHANNELS } from './channels';

/**
 * The footer: a red band across the page with the content in a card that rises
 * from the bottom edge. Brand, the 18+ and BeGambleAware marks and the
 * disclaimers on the left; link columns on the right; the legal line beneath.
 */
export function SiteFooter({ season = null }: { season?: Season | null }) {
  return (
    <footer className="footer">
      <div className="footer-card">
        <div className="footer-top">
          <div className="footer-brand">
            <Link href="/" className="footer-logo" aria-label={`${SITE.name}, home`}>
              <Art name={inSeason('emblem', season)} className="brand-mark" />
              <Art name="wordmark-sm" className="brand-word" />
            </Link>

            <div className="footer-marks">
              <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- third-party mark */}
                <img className="footer-aware" src="/gambleaware.png" alt="BeGambleAware" width={163} height={24} loading="lazy" />
              </a>
              <span className="footer-age" title="You must be 18 or older">
                18+
              </span>
            </div>

            <p className="footer-note">
              We take no responsibility for losses at any casino linked or promoted here. You are responsible for your
              own bets. This is a community rewards site for {ROOBET.name} players under the code{' '}
              <strong>{ROOBET.code}</strong>. It is not a casino, and it is not operated by {ROOBET.name}.
            </p>
            <p className="footer-note">
              The pirate theme is a fan&apos;s tribute. This site is not affiliated with or endorsed by the makers of
              any anime or manga.
            </p>
          </div>

          <nav className="footer-col" aria-label="Explore">
            <h2 className="footer-col-title">Explore</h2>
            <Link href="/">Home</Link>
            <Link href="/leaderboard">Leaderboard</Link>
            <Link href="/shop">Berry Shop</Link>
            <Link href="/battles">Slot Battles</Link>
            <Link href="/bingo">Slot Bingo</Link>
            <Link href="/provider-battles">Provider Battles</Link>
            <Link href="/bonus-hunts">Bonus Hunts</Link>
            <Link href="/calls">Slot Calls</Link>
            <Link href="/hall-of-fame">Hall of Fame</Link>
            <Link href="/claim">Claim a Prize</Link>
            <Link href="/privacy">Privacy</Link>
            <a href={ROOBET.url} target="_blank" rel="noreferrer">
              Visit {ROOBET.name}
            </a>
          </nav>

          {CHANNELS.length > 0 && (
            <nav className="footer-col" aria-label="Social media links">
              <h2 className="footer-col-title">Follow</h2>
              {CHANNELS.map(({ name, href, brand, Icon }) => (
                <a key={name} href={href} target="_blank" rel="noreferrer" style={{ ['--brand' as string]: brand }}>
                  <Icon />
                  {name}
                </a>
              ))}
            </nav>
          )}
        </div>

        <div className="footer-legal">
          <span className="footer-copyright">
            © {new Date().getUTCFullYear()} {SITE.name}. All rights reserved.
          </span>
          <span className="footer-responsible">18+ only. Gamble responsibly.</span>
        </div>
      </div>
    </footer>
  );
}
