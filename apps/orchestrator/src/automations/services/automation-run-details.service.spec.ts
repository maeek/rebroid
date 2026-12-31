import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AutomationRunDetailsService } from './automation-run-details.service';

const open = (cancel: () => Promise<unknown>) => {
  const stored = { id: 'run', status: 'running' };
  const details = new AutomationRunDetailsService(
    { findByOwnerAndId: async () => stored } as never,
    { cancel } as never,
    {} as never,
    { run: (run: unknown) => run } as never,
    {} as never,
  );
  return { details, stored };
};

describe('canceling a run', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('answers before web gives up while the run waits for its machine', async () => {
    let fail = (_error: Error) => undefined as void;
    const { details } = open(
      () => new Promise((_, reject) => (fail = reject as never)),
    );
    const answer = details.cancelRun('owner', 'run');
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(answer).resolves.toMatchObject({ status: 'running' });
    // Nobody waits for it any more, so it must not end the process.
    fail(new Error('database is locked'));
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe('the picture of a run', () => {
  const read = (stepResults: unknown[]) =>
    new AutomationRunDetailsService(
      { findByOwnerAndId: async () => ({ stepResults }) } as never,
      {} as never,
      {} as never,
      { run: (run: unknown) => run } as never,
      {} as never,
    ).getRunPicture('owner', 'run');

  it('is none when the history did not keep it', async () => {
    await expect(
      read([
        { stepId: 'big', output: { dataUrl: '[image omitted; too large]' } },
      ]),
    ).resolves.toEqual({ picture: null });
  });
});
