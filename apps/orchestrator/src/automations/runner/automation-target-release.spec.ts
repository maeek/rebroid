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
