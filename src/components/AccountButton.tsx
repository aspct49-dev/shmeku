'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { formatCount } from '@/lib/format';
import { Art } from './art';
import { loginUrl, useMe } from './client';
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
 * many Berries you hold (a link to your account). The bar has no room for a
 * name beside five links. It also shows the one-line reason
 * when a Kick login did not go through.
 */
export function AccountButton() {
  const me = useMe();
  const path = usePathname();
  const [authError, setAuthError] = useState('');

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
        <Link className="account-chip" href="/account" aria-label={`${me.user.kick.username}, ${formatCount(me.berries)} Berries. Your account`}>
          <Avatar name={me.user.kick.username} src={me.user.kick.avatar} />
          <span className="account-berries">
            <Art name="coin" className="berry" />
            {formatCount(me.berries)}
          </span>
        </Link>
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
