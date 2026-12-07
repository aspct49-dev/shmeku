import 'server-only';

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The site's data: one JSON value per table.
 *
 *   read('players', [])                   the table's value (a copy)
 *   update('players', (list) => …, [])    write what the function returns
 *
 * Updates to one table run one at a time, and if the function throws, nothing
 * is written. Where the tables are kept depends on the host:
 *
 *   A Redis database, when one is connected: the REST address and token that
 *   Vercel's Upstash store puts in the environment (KV_REST_API_URL and
 *   KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and _TOKEN). This is what a
 *   serverless host needs: it has no disk that keeps files, and it may answer
 *   from several copies of the site at once. Each table is one key; an update
 *   takes a lock in Redis, so two copies never write over each other.
 *
 *   Otherwise files, one per table under DATA_DIR (default data/store), held
 *   in memory by the one server process that owns them. A write goes to a
 *   temporary file that is renamed into place, so a crash never leaves half a
 *   table. Run a single process (`next start`) on a disk that persists.
 */

type Cached = { value: unknown; at: number };
type Runtime = { cache: Map<string, Cached>; queues: Map<string, Promise<unknown>> };

// On globalThis so pages and API routes, which Next bundles separately, share it.
const holder = globalThis as typeof globalThis & { __shmekuStore2?: Runtime };
const rt = (holder.__shmekuStore2 ??= { cache: new Map(), queues: new Map() });

/* ------------------------------------------------------------------ redis */

/**
 * The database's REST address and token, under whichever name the host gave
 * them (Vercel lets a store's variables be given a prefix).
 */
function database(): { url: string; token: string } | null {
  for (const [name, value] of Object.entries(process.env)) {
    const m = /^(.*)(KV_REST_API|UPSTASH_REDIS_REST)_URL$/.exec(name);
    const token = m ? process.env[`${m[1]}${m[2]}_TOKEN`] : undefined;
    if (m && value?.trim() && token?.trim()) return { url: value.trim().replace(/\/+$/, ''), token: token.trim() };
  }
  return null;
}

/** Which of the two is in use: said in the admin panel, and checked before a write. */
export const storeKind = (): 'database' | 'files' => (database() ? 'database' : 'files');

/** Another copy of the site may have written since this one last read: a read is trusted for this long. */
const FRESH_MS = 1000;
/** How long an update may hold a table before the lock gives way. */
const LOCK_MS = 20_000;
/** How long an update waits for another copy's update to finish. */
const WAIT_MS = 12_000;

const dataKey = (table: string) => `shmeku:table:${table}`;
const lockKey = (table: string) => `shmeku:lock:${table}`;

// Take the lock and read the table in one step. '' stands for "no such table".
const LOCK_AND_GET = `if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then return {1, redis.call('GET', KEYS[2]) or ''} end return {0, ''}`;
// Write and let go, but only while the lock is still ours.
const SET_AND_RELEASE = `if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('SET', KEYS[2], ARGV[2]) redis.call('DEL', KEYS[1]) return 1 end return 0`;
const RELEASE = `if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) return 1 end return 0`;

async function redis(db: { url: string; token: string }, command: (string | number)[]): Promise<unknown> {
  const res = await fetch(db.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${db.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
  if (!res.ok || !body || body.error) throw new Error(`The database answered ${res.status}${body?.error ? `: ${body.error}` : ''}`);
  return body.result;
}

const parse = (raw: unknown, fallback: unknown) => (typeof raw === 'string' && raw !== '' ? (JSON.parse(raw) as unknown) : structuredClone(fallback));

/* ------------------------------------------------------------------ files */

export const storeDir = () => path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data', 'store'));
const fileOf = (table: string) => path.join(storeDir(), `${table}.json`);

async function readFromFile(table: string, fallback: unknown) {
  try {
    return JSON.parse(await readFile(fileOf(table), 'utf8')) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return structuredClone(fallback);
  }
}

async function writeToFile(table: string, value: unknown) {
  // Vercel has no disk that keeps files: say what is missing instead of failing on a read-only folder.
  if (process.env.VERCEL) throw new Error('No database is connected. Add an Upstash Redis store to this Vercel project, then redeploy.');
  await mkdir(storeDir(), { recursive: true });
  const tmp = `${fileOf(table)}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(value));
  await rename(tmp, fileOf(table));
}

/* ------------------------------------------------------------------- both */

export async function read<T>(table: string, fallback: T): Promise<T> {
  const db = database();
  const held = rt.cache.get(table);
  // The one process that owns the files never needs to look again; a database is shared.
  if (held && (!db || Date.now() - held.at < FRESH_MS)) return structuredClone(held.value) as T;
  const value = db ? parse(await redis(db, ['GET', dataKey(table)]), fallback) : await readFromFile(table, fallback);
  rt.cache.set(table, { value, at: Date.now() });
  return structuredClone(value) as T;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function updateInDatabase<T>(db: { url: string; token: string }, table: string, fn: (current: T) => T | Promise<T>, fallback: T): Promise<T> {
  const mine = randomBytes(12).toString('hex');
  const keys = [lockKey(table), dataKey(table)];
  const started = Date.now();
  let current: T | undefined;
  for (let tries = 0; ; tries++) {
    const got = (await redis(db, ['EVAL', LOCK_AND_GET, 2, ...keys, mine, LOCK_MS])) as [number, string];
    if (Number(got?.[0]) === 1) {
      current = parse(got[1], fallback) as T;
      break;
    }
    if (Date.now() - started > WAIT_MS) throw new Error('The site is busy saving something else. Try again.');
    await pause(Math.min(400, 40 + tries * 30) + Math.random() * 40);
  }

  let next: T;
  try {
    next = await fn(current as T);
  } catch (err) {
    await redis(db, ['EVAL', RELEASE, 1, keys[0], mine]).catch(() => {});
    throw err;
  }
  const kept = await redis(db, ['EVAL', SET_AND_RELEASE, 2, ...keys, mine, JSON.stringify(next)]);
  if (Number(kept) !== 1) throw new Error('Saving took too long and was dropped. Try again.');
  rt.cache.set(table, { value: structuredClone(next), at: Date.now() });
  return structuredClone(next);
}

/** Read, change and write one table. Calls on the same table never overlap. */
export function update<T>(table: string, fn: (current: T) => T | Promise<T>, fallback: T): Promise<T> {
  const run = async () => {
    const db = database();
    if (db) return updateInDatabase(db, table, fn, fallback);
    const next = await fn(await read(table, fallback));
    await writeToFile(table, next);
    rt.cache.set(table, { value: next, at: Date.now() });
    return structuredClone(next);
  };
  // One at a time within this copy of the site too: it saves a wait on the lock.
  const queued = (rt.queues.get(table) ?? Promise.resolve()).then(run, run);
  rt.queues.set(
    table,
    queued.catch(() => {}),
  );
  return queued;
}
