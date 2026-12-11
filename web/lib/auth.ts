// Single-owner passcode auth. Pure functions (node:crypto only) so proxy.ts, server code and tests share them.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'ootd_session';
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 86_400_000;

export type AuthMode = 'open' | 'locked' | 'unconfigured';

/** open: no passcode in development. locked: passcode required. unconfigured: no passcode in production (setup page only). */
export function authMode(env: NodeJS.ProcessEnv = process.env): AuthMode {
  if (env.OOTD_PASSCODE) return 'locked';
  return env.NODE_ENV === 'production' ? 'unconfigured' : 'open';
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

/** Only same-site relative paths survive as a post-login destination. */
export function safeNext(next: unknown): string {
  return typeof next === 'string' && /^\/(?![/\\])/.test(next) ? next : '/';
}
