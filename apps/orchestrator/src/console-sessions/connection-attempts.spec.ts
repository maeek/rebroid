import { it, expect, beforeEach, vi } from 'vitest';
import { attemptLimits, ConnectionAttempts } from './connection-attempts';

const pc = { host: 'pc.test', port: 22 };

let attempts: ConnectionAttempts;
const fail = (times: number, userId = 'alice', computer = pc) => {
  for (let time = 0; time < times; time += 1)
    attempts.notOpened(userId, computer, 'sign_in_refused');
};

beforeEach(() => {
  vi.useFakeTimers();
  attempts = new ConnectionAttempts();
});

it('allows 30 sessions of an account in 5 minutes', () => {
  for (let time = 0; time < attemptLimits.opens; time += 1) {
    expect(attempts.allows('alice', pc)).toBe(true);
    attempts.started('alice');
    vi.advanceTimersByTime(1_000);
  }
  expect(attempts.allows('alice', pc)).toBe(false);
  expect(attempts.allows('bob', pc)).toBe(true);

  // The first of them is 5 minutes old.
  vi.advanceTimersByTime(attemptLimits.windowMs - 30_000);
  expect(attempts.allows('alice', pc)).toBe(true);
});

it('allows 10 failures of an account with a computer, however it is saved', () => {
  fail(attemptLimits.failures);
  expect(attempts.allows('alice', pc)).toBe(false);
  expect(attempts.allows('alice', { ...pc, host: 'PC.test' })).toBe(false);
  expect(attempts.allows('alice', { ...pc, port: 2222 })).toBe(true);
  expect(attempts.allows('bob', pc)).toBe(true);

  vi.advanceTimersByTime(attemptLimits.windowMs);
  expect(attempts.allows('alice', pc)).toBe(true);
});

it('starts anew once a session opened', () => {
  fail(attemptLimits.failures - 1);
  attempts.opened('alice', pc);
  fail(attemptLimits.failures - 1);
  expect(attempts.allows('alice', pc)).toBe(true);
});

it.each([
  'closed',
  'idle',
  'revoked',
  'identity_changed',
  'upstream_failed',
] as const)('does not count a session that ended with %s', (reason) => {
  for (let time = 0; time < attemptLimits.failures; time += 1)
    attempts.notOpened('alice', pc, reason);
  expect(attempts.allows('alice', pc)).toBe(true);
});
