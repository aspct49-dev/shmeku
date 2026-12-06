'use client';

import { useEffect, useState } from 'react';

import type { Me } from '@/lib/types';

/** What the browser components share: one way to call /api, and who is signed in. */

/** GET when there is no body, POST (JSON) when there is. Throws the server's message. */
export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    path,
    body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  );
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(data?.error ?? 'Something went wrong. Try again.');
  return data as T;
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.');

/** Kick login, coming back to `returnTo` afterwards. */
export const loginUrl = (returnTo: string) => `/api/auth/kick/login?return=${encodeURIComponent(returnTo)}`;

/* The signed-in visitor, fetched once and shared by every component that asks. */

const SIGNED_OUT: Me = { user: null, admin: false, mod: false, berries: 0, roobet: null, kickReady: false };

let current: Me | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<(me: Me | null) => void>();

/** Ask the server again: after logging out, or after spending Berries. */
export function refreshMe(): Promise<void> {
  loading = api<Me>('/api/auth/me')
    .then((me) => {
      current = me;
      listeners.forEach((tell) => tell(me));
    })
    .catch(() => {
      // No answer: show the signed-out header instead of an empty corner, and ask again next time.
      loading = null;
      if (!current) listeners.forEach((tell) => tell(SIGNED_OUT));
    });
  return loading;
}

/** null until the first answer arrives. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(current);
  useEffect(() => {
    listeners.add(setMe);
    if (current) setMe(current);
    else if (!loading) void refreshMe();
    return () => {
      listeners.delete(setMe);
    };
  }, []);
  return me;
}
