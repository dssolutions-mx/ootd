// Single-owner passcode auth. Pure functions (node:crypto only) so proxy.ts, server code and tests share them.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'ootd_session';
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 86_400_000;

export type AuthMode = 'open' | 'locked' | 'unconfigured';

/** Long enough that, at the login throttle's rate, guessing it would take longer than anyone's closet matters. */
export const MIN_PASSCODE_LENGTH = 12;

/**
 * locked: a passcode is set and long enough. open: no passcode, and only under `next dev` (NODE_ENV exactly
 * 'development'); anything else fails closed. unconfigured: the setup page only.
 */
export function authMode(env: NodeJS.ProcessEnv = process.env): AuthMode {
  const passcode = env.OOTD_PASSCODE;
  if (passcode) return passcode.length >= MIN_PASSCODE_LENGTH ? 'locked' : 'unconfigured';
  return env.NODE_ENV === 'development' ? 'open' : 'unconfigured';
}

// The signing key is derived from the passcode, so changing the passcode invalidates every session.
// scrypt makes an offline guess from a stolen cookie expensive; memoized because it is deliberately slow.
let cached: { passcode: string; key: Buffer } | undefined;
function keyFor(passcode: string): Buffer {
  if (cached?.passcode !== passcode) cached = { passcode, key: scryptSync(passcode, 'ootd-session-v1', 32) };
  return cached.key;
}

const sign = (passcode: string, expires: number) => createHmac('sha256', keyFor(passcode)).update(`session:${expires}`).digest('base64url');

export function createSessionToken(passcode: string, now = Date.now()): { value: string; expires: Date } {
  const expires = now + SESSION_MS;
  return { value: `${expires}.${sign(passcode, expires)}`, expires: new Date(expires) };
}

export function verifySessionToken(token: string | undefined, passcode: string, now = Date.now()): boolean {
  if (!token) return false;
  const match = /^(\d{1,15})\.([\w-]{43})$/.exec(token);
  if (!match) return false;
  const expires = Number(match[1]);
  if (!(expires > now) || expires > now + SESSION_MS) return false;
  const given = Buffer.from(match[2]!);
  const expected = Buffer.from(sign(passcode, expires));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Constant-time passcode check: both sides are hashed first so their lengths always match. */
export function passcodeMatches(input: string, passcode: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(input), digest(passcode));
}

/**
 * Only same-site paths survive as a post-login destination. Resolved the way a browser would (it drops tabs
 * and newlines, so "/\t/evil.example" means "//evil.example"), then kept only if it stayed on our origin.
 */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !next.startsWith('/')) return '/';
  try {
    const base = 'http://ootd.invalid';
    const url = new URL(next, base);
    return url.origin === base ? url.pathname + url.search + url.hash : '/';
  } catch {
    return '/';
  }
}
