import 'server-only';

import type { Activity } from '@/lib/types';
import { newId, nowSeconds } from './http';
import { background } from './runtime';
import { read, update } from './store';

/** What admins and mods did, newest first. Shown in the admin panel. */

const TABLE = 'activity';
const KEEP = 500;

export function logActivity(actor: string, text: string) {
  const entry: Activity = { id: newId(4), at: nowSeconds(), actor: actor.slice(0, 40), text: text.slice(0, 200) };
  // Never let a failed log line fail the change it describes.
  background(update<Activity[]>(TABLE, (list) => [entry, ...list].slice(0, KEEP), []).catch((err) => console.error('[activity] could not write the log', err)));
}

export const recentActivity = () => read<Activity[]>(TABLE, []);
