import 'server-only';

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import type { Session } from '@/lib/types';

/** Helpers every /api handler shares: signed cookies, responses, input checks. */

/** What a handler is given about the request (built in ./api.ts). */
export type Ctx = {
  req: Request;
  url: URL;
  path: string;
  method: string;
  user: Session | null;
  admin: boolean;
  mod: boolean;
  /** The parsed JSON of a POST, or {}. */
  body: Record<string, unknown>;
  /** The site's public origin, for building absolute links. */
  base: string;
  secure: boolean;
  /** Who to name in the activity log. */
  actor: string;
};

/** A feature answers its own routes and returns null for the rest. */
export type Handler = (ctx: Ctx) => Promise<Response | null>;

export function signedIn(ctx: Ctx): Session {
  if (!ctx.user) throw new InputError('Log in with Kick first.', 401);
  return ctx.user;
}

export function needPost(ctx: Ctx) {
  if (ctx.method !== 'POST') throw new InputError('Use POST.', 405);
}

/** Something the visitor got wrong. The message is shown to them as it is. */
export class InputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const newId = (bytes = 6) => randomBytes(bytes).toString('hex');

/* ---------------------------------------------------------------- cookies */

const sign = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('base64url');

/** base64url(JSON).signature: readable, but any edit breaks the signature. */
export function seal(value: unknown, secret: string): string {
  const data = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${data}.${sign(data, secret)}`;
}

export function unseal<T>(token: string | undefined, secret: string): T | null {
  if (!token) return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const data = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(data, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // a cookie that is not valid percent-encoding is not one of ours
    }
  }
  return out;
}

export const cookie = (name: string, value: string, maxAgeSeconds: number, secure: boolean) =>
  [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`, secure ? 'Secure' : '']
    .filter(Boolean)
    .join('; ');

/* -------------------------------------------------------------- responses */

export function json(status: number, body: unknown, cookies: string[] = []): Response {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(JSON.stringify(body), { status, headers });
}

export function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

/* ----------------------------------------------------------------- inputs */

/** A trimmed, single-spaced string no longer than `max`. */
export function text(raw: unknown, label: string, max: number, required = true): string {
  const value = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (required && !value) throw new InputError(`${label} is required.`);
  if (value.length > max) throw new InputError(`${label} is too long (${max} characters at most).`);
  return value;
}

/** Money or a multiplier: zero or more, to the cent. */
export function amount(raw: unknown, label: string, max = 100_000_000): number {
  const n = Number(raw);
  if (raw === '' || raw === null || raw === undefined || !Number.isFinite(n) || n < 0 || n > max)
    throw new InputError(`${label} must be a number between 0 and ${max.toLocaleString('en-US')}.`);
  return Math.round(n * 100) / 100;
}

export function whole(raw: unknown, label: string, min: number, max: number): number {
  const n = Number(raw);
  if (raw === '' || raw === null || raw === undefined || !Number.isInteger(n) || n < min || n > max)
    throw new InputError(`${label} must be a whole number between ${min.toLocaleString('en-US')} and ${max.toLocaleString('en-US')}.`);
  return n;
}

/** A Kick username as typed, without a leading @. */
export function kickName(raw: unknown): string {
  const name = String(raw ?? '')
    .trim()
    .replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{2,25}$/.test(name)) throw new InputError('Enter a Kick username (letters, numbers and _ only).');
  return name;
}
