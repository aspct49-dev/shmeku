'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { inSeason, type Season } from '@/lib/season';
import { SITE } from '@/lib/site';
import { AccountButton } from './AccountButton';
import { Art } from './art';
import { RoobetButton } from './RoobetButton';

type NavLink = { href: string; label: string };

/** Everything played from chat on stream: one item in the bar, a menu under it. */
const GAMES: NavLink[] = [
  { href: '/battles', label: 'Slot Battles' },
  { href: '/bingo', label: 'Slot Bingo' },
  { href: '/provider-battles', label: 'Provider Battles' },
  { href: '/hall-of-fame', label: 'Hall of Fame' },
];

const BEFORE: NavLink[] = [
  { href: '/leaderboard', label: 'Leaderboard' },
  { href: '/shop', label: 'Shop' },
];
const AFTER: NavLink[] = [
  { href: '/bonus-hunts', label: 'Bonus Hunts' },
  { href: '/calls', label: 'Slot Calls' },
  { href: '/claim', label: 'Claim' },
];

export function SiteHeader({ season = null }: { season?: Season | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [games, setGames] = useState(false);
  const group = useRef<HTMLDivElement>(null);

  // Following a link closes whatever it was in.
  useEffect(() => {
    setOpen(false);
    setGames(false);
  }, [path]);

  // The games menu closes on Escape and on a press anywhere outside it.
  useEffect(() => {
    if (!games) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setGames(false);
      group.current?.querySelector('button')?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!group.current?.contains(e.target as Node)) setGames(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [games]);

  const here = (href: string) => path === href || path.startsWith(`${href}/`);
  const link = (l: NavLink) => (
    <Link key={l.href} href={l.href} aria-current={here(l.href) ? 'page' : undefined}>
      {l.label}
    </Link>
  );

  return (
    <header className="header">
      <div className="wrap header-inner">
        <Link className="brand" href="/" aria-label={`${SITE.name}, home`}>
          <Art name={inSeason('emblem', season)} className="brand-mark" eager />
          <Art name="wordmark-sm" className="brand-word" eager />
        </Link>

        <nav className="nav" id="site-nav" aria-label="Main" data-open={open}>
          {BEFORE.map(link)}

          <div className="nav-group" ref={group} data-open={games}>
            <button
              className="nav-group-btn"
              type="button"
              aria-expanded={games}
              aria-controls="nav-games"
              data-current={GAMES.some((g) => here(g.href)) || undefined}
              onClick={() => setGames((v) => !v)}
            >
              Battles
              <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden>
                <path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div className="nav-menu" id="nav-games">
              <div className="nav-menu-panel">{GAMES.map(link)}</div>
            </div>
          </div>

          {AFTER.map(link)}
        </nav>

        <div className="header-cta">
          <AccountButton />
          <RoobetButton verb="Play" small />
          <button className="nav-toggle" type="button" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen((v) => !v)}>
            <span className="nav-toggle-bars" aria-hidden />
            <span className="nav-toggle-label">Menu</span>
          </button>
        </div>
      </div>
    </header>
  );
}
