import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';
import { onTestFinished, vi } from 'vitest';

/**
 * Lets every timer set for exactly `fromMs` run after `toMs` until the test ends, for a time limit that a test with
 * real sockets would otherwise sit out. Timers of another length keep theirs.
 */
export const shortenTimers = (fromMs: number, toMs: number) => {
  for (const name of ['setTimeout', 'setInterval'] as const) {
    const set = globalThis[name] as (...args: unknown[]) => unknown;
    vi.stubGlobal(name, (run: unknown, ms?: number, ...rest: unknown[]) =>
      set(run, ms === fromMs ? toMs : ms, ...rest),
    );
  }
  const { timeout } = AbortSignal;
  AbortSignal.timeout = (ms) =>
    timeout.call(AbortSignal, ms === fromMs ? toMs : ms);
  onTestFinished(() => void (AbortSignal.timeout = timeout));
};

/**
 * Lets the delays of `node:timers/promises` take 5 ms at most until the test ends, for a wait between attempts.
 * Returns how long each delay since then would have been.
 */
export const shortenDelays = () => {
  const { setTimeout: delay } = timers;
  const set = (replacement: typeof delay) => {
    timers.setTimeout = replacement;
    syncBuiltinESMExports();
  };
  const asked: number[] = [];
  set((ms = 0, ...rest) => {
    asked.push(ms);
    return delay(Math.min(ms, 5), ...rest);
  });
  onTestFinished(() => set(delay));
  return asked;
};
