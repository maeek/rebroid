import { NotFoundException } from '@nestjs/common';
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
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('answers with the ended run', async () => {
    const { details, stored } = open(async () => {
      stored.status = 'canceled';
      return stored;
    });
    await expect(details.cancelRun('owner', 'run')).resolves.toMatchObject({
      status: 'canceled',
    });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('answers before web gives up while the run waits for its machine', async () => {
    let fail = (_error: Error) => undefined as void;
    const { details } = open(
      () => new Promise((_, reject) => (fail = reject as never)),
    );
    const answer = details.cancelRun('owner', 'run');
    await jest.advanceTimersByTimeAsync(20_000);
    await expect(answer).resolves.toMatchObject({ status: 'running' });
    // Nobody waits for it any more, so it must not end the process.
    fail(new Error('database is locked'));
    await jest.advanceTimersByTimeAsync(0);
  });

  it('refuses a run that is not there', async () => {
    const { details } = open(async () => {
      throw new NotFoundException();
    });
    await expect(details.cancelRun('owner', 'run')).rejects.toThrow(
      NotFoundException,
    );
  });
});
