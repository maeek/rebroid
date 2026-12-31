import { it, expect, vi } from 'vitest';
import { AutomationTargetRelease } from './automation-target-release';

it('releases the held device before finishing the run and only once', async () => {
  const order: string[] = [];
  const release = vi.fn(async () => {
    order.push('release');
  });
  const targetRelease = new AutomationTargetRelease(() => {
    throw new Error('A successful release reports no error.');
  });
  targetRelease.hold(release);
  await targetRelease.releaseThenFinish(async () => {
    order.push('finish');
  });
  await targetRelease.release();
  expect(order).toEqual(['release', 'finish']);
  expect(release).toHaveBeenCalledTimes(1);
});

it('still finishes the run when the release fails, and reports the failure', async () => {
  const failure = new Error('Device did not disconnect.');
  const reported: unknown[] = [];
  const finish = vi.fn().mockResolvedValue(undefined);
  const targetRelease = new AutomationTargetRelease((error) =>
    reported.push(error),
  );
  targetRelease.hold(() => Promise.reject(failure));
  await targetRelease.releaseThenFinish(finish);
  expect(reported).toEqual([failure]);
  expect(finish).toHaveBeenCalledTimes(1);
});

it('finishes a run that holds no device', async () => {
  const finish = vi.fn().mockResolvedValue(undefined);
  const targetRelease = new AutomationTargetRelease(vi.fn());
  targetRelease.hold(undefined);
  await targetRelease.releaseThenFinish(finish);
  expect(finish).toHaveBeenCalledTimes(1);
});
