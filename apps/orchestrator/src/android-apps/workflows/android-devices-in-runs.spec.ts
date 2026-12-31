import { describe, it, expect, vi } from 'vitest';
import { InactivityService } from '../services/inactivity.service';
import { AndroidDevicesInRuns } from './android-devices-in-runs';

const createWorld = (noteUse = vi.fn().mockResolvedValue(undefined)) => {
  const inRuns = new AndroidDevicesInRuns({ noteUse } as never);
  const stopIfInactive = vi.fn().mockResolvedValue(undefined);
  const sweep = new InactivityService(
    {
      findInactiveRunningApplications: async () => [
        { id: 'in-run' },
        { id: 'unused' },
      ],
    } as never,
    { stopIfInactive } as never,
    inRuns,
  );
  const stoppedBySweep = async () => {
    stopIfInactive.mockClear();
    await sweep.stopInactiveApplications();
    return stopIfInactive.mock.calls.map(([{ id }]) => id);
  };
  return { inRuns, noteUse, stoppedBySweep };
};

describe('AndroidDevicesInRuns', () => {
  it('keeps the idle stop away from a device until its run lets go', async () => {
    const { inRuns, noteUse, stoppedBySweep } = createWorld();
    const letGo = await inRuns.hold('in-run', 'owner');
    expect(noteUse).toHaveBeenCalledTimes(1);
    await expect(stoppedBySweep()).resolves.toEqual(['unused']);

    await letGo();
    expect(noteUse).toHaveBeenCalledTimes(2);
    expect(noteUse).toHaveBeenLastCalledWith(
      'in-run',
      'owner',
      expect.any(Date),
    );
    await expect(stoppedBySweep()).resolves.toEqual(['in-run', 'unused']);
  });

  it('keeps the hold of the next run when a canceled one lets go late', async () => {
    const { inRuns, stoppedBySweep } = createWorld();
    const canceled = await inRuns.hold('in-run', 'owner');
    const next = await inRuns.hold('in-run', 'owner');
    await canceled();
    await canceled();
    await expect(stoppedBySweep()).resolves.toEqual(['unused']);
    await next();
    expect(inRuns.has('in-run')).toBe(false);
  });

  it('still holds and lets go when the use cannot be stored', async () => {
    const { inRuns } = createWorld(
      vi.fn().mockRejectedValue(new Error('database is locked')),
    );
    const letGo = await inRuns.hold('in-run', 'owner');
    expect(inRuns.has('in-run')).toBe(true);
    await letGo();
    expect(inRuns.has('in-run')).toBe(false);
  });
});
