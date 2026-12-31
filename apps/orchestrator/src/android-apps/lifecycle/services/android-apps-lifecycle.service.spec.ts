import { describe, it, expect, vi } from 'vitest';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../../instance-admission/instance-admission.service';
import type { InactivityCandidate } from '../../common/utils/android-apps-inactivity.utils';
import { AndroidAppsLifecycleService } from './android-apps-lifecycle.service';

const restoreConflict = expect.objectContaining({
  response: expect.objectContaining({ code: 'restore_in_progress' }),
});

const setup = () => {
  const creation = {
    create: vi.fn(() => Promise.resolve({ id: 'created' })),
    clone: vi.fn(() => Promise.resolve({ id: 'cloned' })),
  };
  const configuration = {
    update: vi.fn(() => Promise.resolve({ id: 'app-1' })),
    deleteSavedProfile: vi.fn(() => Promise.resolve({ id: 'app-1' })),
    updateApk: vi.fn(() => Promise.resolve({ id: 'app-1' })),
  };
  const power = {
    start: vi.fn(() => Promise.resolve({ id: 'app-1' })),
    recreate: vi.fn(() => Promise.resolve({ id: 'app-1' })),
    stop: vi.fn(() => Promise.resolve({ id: 'app-1' })),
    stopIfInactive: vi.fn(() => Promise.resolve()),
  };
  const removal = { request: vi.fn(() => Promise.resolve({ id: 'app-1' })) };
  const runtimeOperations = {
    interrupt: (_id: string, operation: () => Promise<unknown>) => operation(),
    runIfIdle: (_id: string, operation: () => Promise<unknown>) => operation(),
  };
  const admission = new InstanceAdmissionService();
  const disk = new FakeHostDisk();
  const lifecycle = new AndroidAppsLifecycleService(
    creation as never,
    configuration as never,
    power as never,
    removal as never,
    runtimeOperations as never,
    admission,
    disk,
    {} as never,
  );
  return {
    admission,
    disk,
    creation,
    configuration,
    lifecycle,
    power,
    removal,
  };
};

describe('AndroidAppsLifecycleService admission', () => {
  it('refuses new device work with the restore conflict once admission closes', async () => {
    const { admission, creation, configuration, lifecycle, power, removal } =
      setup();
    await admission.close();

    const commands = [
      () => lifecycle.create({} as never),
      () => lifecycle.clone('app-1', {} as never),
      () => lifecycle.start('app-1'),
      () => lifecycle.recreate('app-1'),
      () => lifecycle.update('app-1', {} as never),
      () => lifecycle.updateApk('app-1', {} as never),
      () => lifecycle.deleteSavedProfile('app-1', 'work'),
      () => lifecycle.remove('app-1', {} as never),
    ];
    for (const command of commands)
      await expect(command()).rejects.toEqual(restoreConflict);

    for (const service of [creation, configuration, power, removal])
      for (const method of Object.values(service))
        expect(method).not.toHaveBeenCalled();
  });

  it('still stops devices while admission is closed', async () => {
    const { admission, lifecycle, power } = setup();
    await admission.close();

    await expect(lifecycle.stop('app-1')).resolves.toEqual({ id: 'app-1' });
    await lifecycle.stopIfInactive({ id: 'app-2' } as InactivityCandidate);

    expect(power.stop).toHaveBeenCalledWith('app-1', {});
    expect(power.stopIfInactive).toHaveBeenCalledWith({ id: 'app-2' });
  });

  it('drains an admitted start before admission finishes closing', async () => {
    const { admission, lifecycle, power } = setup();
    let finishStart!: () => void;
    power.start.mockReturnValueOnce(
      new Promise((resolve) => {
        finishStart = () => resolve({ id: 'app-1' });
      }),
    );
    const started = lifecycle.start('app-1');
    let closed = false;
    const closing = admission.close().then(() => {
      closed = true;
    });

    await Promise.resolve();
    expect(closed).toBe(false);
    finishStart();
    await closing;

    await expect(started).resolves.toEqual({ id: 'app-1' });
  });
});

describe('AndroidAppsLifecycleService on a full disk', () => {
  it('refuses to create, clone or recreate a device, and still stops and removes one', async () => {
    const { disk, creation, configuration, lifecycle, power, removal } =
      setup();
    disk.full = true;

    for (const command of [
      () => lifecycle.create({} as never),
      () => lifecycle.clone('app-1', {} as never),
      () => lifecycle.recreate('app-1'),
      () => lifecycle.stopForRestart('app-1'),
    ])
      await expect(command()).rejects.toEqual(diskLowRefusal);
    expect(creation.create).not.toHaveBeenCalled();
    expect(creation.clone).not.toHaveBeenCalled();
    expect(power.recreate).not.toHaveBeenCalled();
    expect(power.stop).not.toHaveBeenCalled();

    await lifecycle.stop('app-1');
    await lifecycle.stopIfInactive({ id: 'app-2' } as InactivityCandidate);
    await lifecycle.remove('app-1', {} as never);
    await lifecycle.deleteSavedProfile('app-1', 'work');
    expect(power.stop).toHaveBeenCalledTimes(1);
    expect(power.stopIfInactive).toHaveBeenCalledTimes(1);
    expect(removal.request).toHaveBeenCalledTimes(1);
    expect(configuration.deleteSavedProfile).toHaveBeenCalledTimes(1);
  });

  it('starts a device again that Rebroid stopped itself', async () => {
    const { lifecycle, power } = setup();

    await lifecycle.startAgain('app-1', 2);

    expect(power.start).toHaveBeenCalledWith('app-1', {}, 2, {
      ranBefore: true,
    });
  });
});
