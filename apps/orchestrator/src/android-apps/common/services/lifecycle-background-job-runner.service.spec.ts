import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { LifecycleConfigService } from '../../../config/lifecycle-config.service';
import type { AndroidAppLifecycleReservation } from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsProvisioningTrackerService } from './android-apps-provisioning-tracker.service';
import { LifecycleBackgroundJobRunner } from './lifecycle-background-job-runner.service';

const reservation = (id: string, applicationId = 'app-1') =>
  ({ id, applicationId }) as AndroidAppLifecycleReservation;

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('LifecycleBackgroundJobRunner', () => {
  let tracker: AndroidAppsProvisioningTrackerService;
  let runner: LifecycleBackgroundJobRunner;

  beforeEach(() => {
    tracker = new AndroidAppsProvisioningTrackerService();
    runner = new LifecycleBackgroundJobRunner(
      { maxConcurrentJobs: 2 } as LifecycleConfigService,
      tracker,
    );
  });

  it('runs one application’s jobs in submission order and ignores duplicates', async () => {
    const order: string[] = [];
    const first = deferred();
    runner.schedule(reservation('job-1'), async () => {
      order.push('job-1 start');
      await first.promise;
      order.push('job-1 end');
    });
    runner.schedule(reservation('job-1'), async () => {
      order.push('duplicate');
    });
    runner.schedule(reservation('job-2'), async () => {
      order.push('job-2');
    });
    await flush();
    expect(order).toEqual(['job-1 start']);

    first.resolve();
    await flush();
    await flush();
    expect(order).toEqual(['job-1 start', 'job-1 end', 'job-2']);
    expect(runner.hasWork('app-1')).toBe(false);
  });

  it('only schedules accepted reservations', async () => {
    const operation = vi.fn().mockResolvedValue(undefined);

    await expect(runner.submit(Promise.resolve(null), operation)).resolves.toBe(
      null,
    );
    const accepted = reservation('job-1');
    await expect(
      runner.submit(Promise.resolve(accepted), operation),
    ).resolves.toBe(accepted);
    await flush();
    expect(operation).toHaveBeenCalledWith(accepted);
  });

  it('keeps running later jobs after a failure', async () => {
    const later = vi.fn().mockResolvedValue(undefined);
    runner.schedule(reservation('job-1'), () =>
      Promise.reject(new Error('boom')),
    );
    runner.schedule(reservation('job-2'), later);
    await flush();
    await flush();
    expect(later).toHaveBeenCalled();
  });

  it('drains started work and withdraws queued work before an interruption', async () => {
    const started = deferred();
    const order: string[] = [];
    runner.schedule(reservation('job-1'), async () => {
      order.push('job-1 start');
      await started.promise;
      order.push('job-1 end');
    });
    const queued = vi.fn();
    runner.schedule(reservation('job-2'), queued);
    await flush();

    const interrupted = runner.interrupt('app-1', async () => {
      order.push('interrupt');
      // New work is refused while the interruption runs.
      expect(tracker.isCancelled('app-1')).toBe(true);
      return 'done';
    });
    await flush();
    expect(order).toEqual(['job-1 start']);

    started.resolve();
    await expect(interrupted).resolves.toBe('done');
    expect(order).toEqual(['job-1 start', 'job-1 end', 'interrupt']);
    expect(queued).not.toHaveBeenCalled();
    expect(tracker.isCancelled('app-1')).toBe(false);
  });

  it('refuses work for a cancelled application', async () => {
    tracker.cancel('app-1');
    const operation = vi.fn();
    runner.schedule(reservation('job-1'), operation);
    await flush();
    expect(operation).not.toHaveBeenCalled();
    expect(runner.hasWork('app-1')).toBe(false);
  });

  it('resets cancellation even when the interruption fails', async () => {
    await expect(
      runner.interrupt('app-1', () => Promise.reject(new Error('failed'))),
    ).rejects.toThrow('failed');
    expect(tracker.isCancelled('app-1')).toBe(false);
  });

  it('runs tracked follow-up work outside the job limit and keeps it visible', async () => {
    const holds = [deferred(), deferred()];
    // Fill both shared slots with other apps' jobs.
    holds.forEach((hold, index) =>
      runner.schedule(
        reservation(`busy-${index}`, `app-${index + 2}`),
        () => hold.promise,
      ),
    );
    tracker.cancel('app-1');
    const finish = deferred();
    const tracked = vi.fn(() => finish.promise);
    runner.track('app-1', 'stop:1', tracked);
    await flush();
    expect(tracked).toHaveBeenCalledTimes(1);
    expect(runner.hasWork('app-1')).toBe(true);

    tracker.reset('app-1');
    const interrupted = runner.interrupt('app-1', async () => 'after stop');
    finish.resolve();
    await expect(interrupted).resolves.toBe('after stop');
    await runner.settled('app-1');
    expect(runner.hasWork('app-1')).toBe(false);
    holds.forEach((hold) => hold.resolve());
  });
});
