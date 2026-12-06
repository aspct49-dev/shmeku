import 'server-only';

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The site's data: one JSON file per table under DATA_DIR (default data/store).
 *
 *   read('players', [])                   the table's value (a copy)
 *   update('players', (list) => …, [])    write what the function returns
 *
 * A write goes to a temporary file that is renamed into place, so a crash never
 * leaves half a table, and updates to one table run one at a time. If the
 * function throws, nothing is written.
 *
 * The tables are held in memory by the one server process that owns them. Run
 * a single process (`next start`), on a host with a disk that persists: a
 * serverless host would lose every change.
 */

type Runtime = { cache: Map<string, unknown>; queues: Map<string, Promise<unknown>> };

// On globalThis so pages and API routes, which Next bundles separately, share it.
const holder = globalThis as typeof globalThis & { __shmekuStore?: Runtime };
const rt = (holder.__shmekuStore ??= { cache: new Map(), queues: new Map() });

export const storeDir = () => path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data', 'store'));
const fileOf = (table: string) => path.join(storeDir(), `${table}.json`);

export async function read<T>(table: string, fallback: T): Promise<T> {
  if (!rt.cache.has(table)) {
    let value: unknown;
    try {
      value = JSON.parse(await readFile(fileOf(table), 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      value = structuredClone(fallback);
    }
    rt.cache.set(table, value);
  }
  return structuredClone(rt.cache.get(table)) as T;
}

async function write(table: string, value: unknown) {
  await mkdir(storeDir(), { recursive: true });
  const tmp = `${fileOf(table)}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(value));
  await rename(tmp, fileOf(table));
  rt.cache.set(table, value);
}

/** Read, change and write one table. Calls on the same table never overlap. */
export function update<T>(table: string, fn: (current: T) => T | Promise<T>, fallback: T): Promise<T> {
  const run = async () => {
    const next = await fn(await read(table, fallback));
    await write(table, next);
    return structuredClone(next);
  };
  const queued = (rt.queues.get(table) ?? Promise.resolve()).then(run, run);
  rt.queues.set(
    table,
    queued.catch(() => {}),
  );
  return queued;
}
