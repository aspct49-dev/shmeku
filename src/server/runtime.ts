import 'server-only';

/**
 * Where the site is running, and the work it does on the side.
 *
 * On a server that stays up (`next start`), the site keeps a chat socket open
 * and a timer running. On a serverless host (Vercel) there is no process that
 * stays up: a function answers a request and is frozen, so there the chat
 * arrives by Kick's webhook, the timed work is done as requests come in (and
 * by a daily cron), and nothing may be left running after the answer unless
 * the host is told to wait for it.
 *
 *   background(promise)   work that need not hold up the answer
 *   settle()              wait until all of it is done
 *
 * ./api.ts hands `settle` to Next's `after`, which keeps a serverless function
 * alive until it is finished.
 */

/** True on a host with no process that stays up. SERVERLESS=1 says so by hand, for trying it locally. */
export const serverless = () => Boolean(process.env.VERCEL) || process.env.SERVERLESS === '1';

// On globalThis so pages and API routes, which Next bundles separately, share it.
const holder = globalThis as typeof globalThis & { __shmekuBackground?: Set<Promise<unknown>> };
const pending = (holder.__shmekuBackground ??= new Set());

/** Run this beside the answer. It must do its own error handling: a rejection is only logged. */
export function background(work: Promise<unknown>) {
  const tracked = work.catch((err) => console.error('[background]', err)).finally(() => pending.delete(tracked));
  pending.add(tracked);
}

/** Wait for everything handed to `background`, including what that work starts in turn. */
export async function settle() {
  while (pending.size > 0) await Promise.allSettled([...pending]);
}
