import {
  connectionAttemptLimits,
  ConnectionAttempts,
} from './connection-attempts';

const { opens, windowMs } = connectionAttemptLimits;

describe('ConnectionAttempts', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const takeAll = (attempts: ConnectionAttempts, userId: string) =>
    Array.from({ length: opens }, () => attempts.take(userId));

  it('lets each account open as many as the limit in the window', () => {
    const attempts = new ConnectionAttempts();

    expect(takeAll(attempts, 'alice')).not.toContain(false);
    expect(attempts.take('alice')).toBe(false);
    expect(attempts.take('bob')).toBe(true);
  });

  it('forgets each one after the window, and does not count refused ones', () => {
    const attempts = new ConnectionAttempts();
    attempts.take('alice');
    jest.advanceTimersByTime(windowMs / 2);
    for (let left = opens - 1; left > 0; left -= 1) attempts.take('alice');
    expect(attempts.take('alice')).toBe(false);

    jest.advanceTimersByTime(windowMs / 2);

    expect(attempts.take('alice')).toBe(true);
    expect(attempts.take('alice')).toBe(false);
  });
});
