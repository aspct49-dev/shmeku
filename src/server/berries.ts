import 'server-only';

import type { BerryEntry, Purse } from '@/lib/types';
import { InputError, newId, nowSeconds } from './http';
import { read, update } from './store';

/**
 * Berries: the site's points. Kept here, by Kick username, so a viewer can be
 * given Berries before they have ever logged in; the balance is waiting when
 * they sign in with that Kick account.
 *
 * Table `berries`: { '@name': { name, balance, earned } }  (name lower-cased;
 * the @ keeps a username from ever colliding with an object's own keys).
 * Table `berriesLog`: every change, newest first.
 */

const LEDGER = 'berries';
const LOG = 'berriesLog';
const KEEP = 2000;

type Ledger = Record<string, Purse>;
const keyOf = (name: string) => `@${name.toLowerCase()}`;

export async function purseOf(name: string): Promise<Purse> {
  const all = await read<Ledger>(LEDGER, {});
  return all[keyOf(name)] ?? { name, balance: 0, earned: 0 };
}

export const balanceOf = async (name: string) => (await purseOf(name)).balance;

/**
 * Add (+) or take (−) Berries. A balance never goes below zero: taking more
 * than there is fails and changes nothing. Returns the new balance.
 */
export async function adjustBerries(
  name: string,
  delta: number,
  entry: { kind: BerryEntry['kind']; reason: string; by: string },
): Promise<number> {
  if (!Number.isInteger(delta) || delta === 0) throw new InputError('Enter a whole number of Berries, not zero.');
  let balance = 0;
  await update<Ledger>(
    LEDGER,
    (all) => {
      const key = keyOf(name);
      const purse = all[key] ?? { name, balance: 0, earned: 0 };
      if (purse.balance + delta < 0) throw new InputError('Not enough Berries.', 409);
      purse.balance += delta;
      // A refund is the player's own Berries coming back, not something earned.
      if (delta > 0 && entry.kind !== 'refund') purse.earned += delta;
      purse.name = name;
      all[key] = purse;
      balance = purse.balance;
      return all;
    },
    {},
  );
  const line: BerryEntry = { id: newId(4), at: nowSeconds(), kick: name, delta, ...entry };
  await update<BerryEntry[]>(LOG, (log) => [line, ...log].slice(0, KEEP), []);
  return balance;
}

/**
 * Give the same number of Berries to many viewers at once: one write to the
 * ledger and ONE line in the log, however many were paid (a line each would
 * push everything else out of a log that keeps 2,000). The line's `kick` says
 * how many were paid, `delta` what each of them got, and `reason` is the
 * summary, for example "Chatting: 14 viewers, 5 Berries each".
 *
 * A name listed twice (in any letter case) is paid once. Returns how many were paid.
 */
export async function creditMany(
  names: string[],
  each: number,
  entry: { kind: BerryEntry['kind']; reason: (paid: number) => string; by: string },
): Promise<number> {
  if (!Number.isInteger(each) || each <= 0) throw new InputError('Enter a whole number of Berries, more than zero.');
  const unique = new Map<string, string>();
  for (const raw of names) {
    const name = raw.trim();
    if (name && !unique.has(keyOf(name))) unique.set(keyOf(name), name);
  }
  if (unique.size === 0) return 0;

  await update<Ledger>(
    LEDGER,
    (all) => {
      for (const [key, name] of unique) {
        const purse = all[key] ?? { name, balance: 0, earned: 0 };
        purse.balance += each;
        purse.earned += each;
        purse.name = name;
        all[key] = purse;
      }
      return all;
    },
    {},
  );
  const paid = unique.size;
  const line: BerryEntry = { id: newId(4), at: nowSeconds(), kick: `${paid.toLocaleString('en-US')} ${paid === 1 ? 'viewer' : 'viewers'}`, delta: each, kind: entry.kind, reason: entry.reason(paid), by: entry.by };
  await update<BerryEntry[]>(LOG, (log) => [line, ...log].slice(0, KEEP), []);
  return paid;
}

/**
 * Give different numbers of Berries to many viewers in one write, under ONE
 * line in the log that is kept up to date: a line with the same id as an
 * earlier one takes its place at the top instead of adding another. Chat pays
 * a Berry at a time, all stream long; this keeps that to a line per half hour.
 */
export async function creditBatch(amounts: { name: string; amount: number }[], line: Omit<BerryEntry, 'at'>): Promise<void> {
  const due = amounts.filter((a) => a.name.trim() && Number.isInteger(a.amount) && a.amount > 0);
  if (due.length === 0) return;
  await update<Ledger>(
    LEDGER,
    (all) => {
      for (const { name, amount } of due) {
        const key = keyOf(name.trim());
        const purse = all[key] ?? { name: name.trim(), balance: 0, earned: 0 };
        purse.balance += amount;
        purse.earned += amount;
        purse.name = name.trim();
        all[key] = purse;
      }
      return all;
    },
    {},
  );
  const entry: BerryEntry = { ...line, at: nowSeconds() };
  await update<BerryEntry[]>(LOG, (log) => [entry, ...log.filter((l) => l.id !== entry.id)].slice(0, KEEP), []);
}

export async function allPurses(): Promise<Purse[]> {
  return Object.values(await read<Ledger>(LEDGER, {}));
}

/** Who has earned the most, all time. Spending does not move you down. */
export async function topEarners(count: number): Promise<Purse[]> {
  return (await allPurses())
    .filter((p) => p.earned > 0)
    .sort((a, b) => b.earned - a.earned)
    .slice(0, count);
}

export const berriesLog = () => read<BerryEntry[]>(LOG, []);
