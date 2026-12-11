import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authMode, createSessionToken, passcodeMatches, safeNext, verifySessionToken } from './auth.ts';

test('a session token verifies only with the passcode that signed it, until it expires', () => {
  const now = Date.UTC(2026, 11, 10);
  const { value, expires } = createSessionToken('hunter2', now);
  assert.equal(verifySessionToken(value, 'hunter2', now), true);
  assert.equal(verifySessionToken(value, 'hunter3', now), false, 'changing the passcode logs everyone out');
  assert.equal(verifySessionToken(value, 'hunter2', expires.getTime()), false, 'expired');
  assert.equal(verifySessionToken(undefined, 'hunter2', now), false);
  assert.equal(verifySessionToken('garbage', 'hunter2', now), false);
  const [exp, sig] = value.split('.');
  assert.equal(verifySessionToken(`${Number(exp) + 1}.${sig}`, 'hunter2', now), false, 'tampered expiry');
  assert.equal(verifySessionToken(`${Number(exp) + 86_400_000 * 365}.${sig}`, 'hunter2', now), false, 'expiry beyond 30 days');
});

test('passcode compare, redirect target and mode', () => {
  assert.equal(passcodeMatches('1234', '1234'), true);
  assert.equal(passcodeMatches('123', '1234'), false);
  assert.equal(safeNext('/closet?x=1'), '/closet?x=1');
  assert.equal(safeNext('//evil.example'), '/');
  assert.equal(safeNext('/\\evil.example'), '/');
  assert.equal(safeNext('https://evil.example'), '/');
  assert.equal(authMode({ NODE_ENV: 'development' }), 'open');
  assert.equal(authMode({ NODE_ENV: 'production' }), 'unconfigured');
  assert.equal(authMode({ NODE_ENV: 'production', OOTD_PASSCODE: 'x' }), 'locked');
});
