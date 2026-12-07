'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { formatCount } from '@/lib/format';
import { Art } from './art';
import { api, loginUrl, useMe } from './client';
import { KickIcon } from './icons';

/** A Kick profile picture, or the first letter of the name on a coin. */
export function Avatar({ name, src, className = '' }: { name: string; src: string | null; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- Kick's own CDN, already small
    <img className={`avatar ${className}`} src={src} alt="" width={34} height={34} loading="lazy" referrerPolicy="no-referrer" />
  ) : (
    <span className={`avatar avatar--letter ${className}`} aria-hidden>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * The header's account corner: "Log in" with Kick, or your Kick picture and how
 * many Berries you hold. The bar has no room for a name beside five links.
 * Pressing the picture opens a short menu: the admin panel for an admin or a
 * mod, your account, a prize claim, and the way out. It also shows the
 * one-line reason when a Kick login did not go through.
 */
export function AccountButton() {
  const me = useMe();
  const path = usePathname();
  const [authError, setAuthError] = useState('');
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  // Following a link closes the menu.
  useEffect(() => setOpen(false), [path]);

  // So do Escape and a press anywhere outside it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      menu.current?.querySelector('button')?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  async function logout() {
    setLeaving(true);
    await api('/api/auth/logout', {}).catch(() => {});
    // A full load, so every part of the page forgets who was signed in.
    window.location.assign('/');
  }

  const here = (href: string) => (path === href ? 'page' : undefined);

  // A failed login comes back as ?auth_error=…: show it once, then tidy the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    const message = url.searchParams.get('auth_error');
    if (!message) return;
    setAuthError(message);
    url.searchParams.delete('auth_error');
    window.history.replaceState(null, '', url.pathname + url.search);
  }, [path]);

  return (
    <>
      {me === null ? (
        <span className="account-wait" aria-hidden />
      ) : me.user ? (
        <div className="account-menu" ref={menu} data-open={open}>
          <button
            className="account-chip"
            type="button"
            aria-expanded={open}
            aria-controls="account-menu"
            aria-label={`${me.user.kick.username}, ${formatCount(me.berries)} Berries. Your menu`}
            onClick={() => setOpen((v) => !v)}
          >
            <Avatar name={me.user.kick.username} src={me.user.kick.avatar} />
            <span className="account-berries">
              <Art name="coin" className="berry" />
              {formatCount(me.berries)}
            </span>
            <svg viewBox="0 0 12 8" width="10" height="7" aria-hidden>
              <path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {/* A press on a link closes the menu even when it leads to the page already open. */}
          <div className="account-drop" id="account-menu" onClick={() => setOpen(false)}>
            <div className="nav-menu-panel">
              {(me.admin || me.mod) && (
                <Link href="/admin" data-staff aria-current={here('/admin')}>
                  Admin Panel
                </Link>
              )}
              <Link href="/account" aria-current={here('/account')}>
                Your Account
              </Link>
              <Link href="/claim" aria-current={here('/claim')}>
                Claim a Prize
              </Link>
              <button type="button" onClick={logout} disabled={leaving}>
                Log Out
              </button>
            </div>
          </div>
        </div>
      ) : (
        <a className="btn btn-small btn-kick" href={loginUrl(path)}>
          <KickIcon />
          Log in
        </a>
      )}

      {authError && (
        <div className="auth-error" role="alert">
          <span>{authError}</span>
          <button type="button" onClick={() => setAuthError('')} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </>
  );
}
