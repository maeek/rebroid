import { Logger } from '@nestjs/common';
import type { ManagedAutomationTarget } from '../contracts/android-apps-automation.port';
import { AndroidConfiguredDisplay } from './android-configured-display';

const target = { id: 'device-1' } as ManagedAutomationTarget;
const { signal } = new AbortController();

const createWorld = () => {
  const holdDisplaySize = jest.fn().mockResolvedValue(undefined);
  const releaseDisplaySize = jest.fn().mockResolvedValue(undefined);
  const display = new AndroidConfiguredDisplay({
    holdDisplaySize,
    releaseDisplaySize,
  });
  return { display, holdDisplaySize, releaseDisplaySize };
};

describe('AndroidConfiguredDisplay', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renews one hold every minute until it is released', async () => {
    const { display, holdDisplaySize, releaseDisplaySize } = createWorld();
    const release = await display.hold(target, signal);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(holdDisplaySize).toHaveBeenCalledTimes(3);
    const ids = new Set(holdDisplaySize.mock.calls.map(([, id]) => id));
    expect(ids.size).toBe(1);

    await release();
    expect(releaseDisplaySize).toHaveBeenCalledWith(target, [...ids][0]);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(holdDisplaySize).toHaveBeenCalledTimes(3);
  });

  it('never fails the run', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
    const { display, holdDisplaySize, releaseDisplaySize } = createWorld();
    holdDisplaySize.mockRejectedValue(new Error('No sidecar.'));
    releaseDisplaySize.mockRejectedValue(new Error('Stopped.'));
    const release = await display.hold(target, signal);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('No sidecar.'));
    await expect(release()).resolves.toBeUndefined();
  });
});
