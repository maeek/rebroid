import { describe, it, expect, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { AndroidAppsBackupService } from './android-apps-backup.service';

const stored = (
  status: AndroidApplicationStatus,
  stage: AndroidApplicationLifecycleStage,
) => ({
  id: 'app-1',
  status,
  lifecycleStage: stage,
  statusMessage: 'Stop failed.',
});

const stopped = {
  status: AndroidApplicationStatus.Stopped,
  lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
};

const createService = () => {
  const states: ReturnType<typeof stored>[] = [];
  const lifecycle = {
    stop: vi.fn(async () => ({})),
    startAgain: vi.fn(async () => ({})),
  };
  const queries = {
    getStored: vi.fn(async () =>
      states.length > 1 ? states.shift()! : states[0],
    ),
  };
  const limits = {
    openDeviceLimit: vi.fn(async (): Promise<number | undefined> => undefined),
  };
  const applications = {
    findAll: vi.fn(async () => [
      {
        id: 'app-1',
        name: 'Phone',
        ...stopped,
      },
      {
        id: 'app-2',
        name: 'Tablet',
        status: AndroidApplicationStatus.Running,
        lifecycleStage: AndroidApplicationLifecycleStage.Ready,
      },
      {
        id: 'app-3',
        name: 'Stopping',
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
      },
      {
        id: 'removed',
        name: 'Old',
        status: AndroidApplicationStatus.Removing,
      },
    ]),
  };
  const service = new AndroidAppsBackupService(
    applications as never,
    lifecycle as never,
    queries as never,
    limits,
    { pollIntervalMs: 1, stopTimeoutMs: 30_000 },
  );
  return { service, states, lifecycle, limits };
};

describe('AndroidAppsBackupService', () => {
  it('lists the devices that are not being removed, and which of them a restore must stop', async () => {
    const { service } = createService();
    await expect(service.list()).resolves.toEqual([
      { id: 'app-1', name: 'Phone', running: false, losesFiles: false },
      { id: 'app-2', name: 'Tablet', running: true, losesFiles: false },
      { id: 'app-3', name: 'Stopping', running: true, losesFiles: false },
    ]);
  });

  it('stops through the normal Stop path and waits until the device is stopped', async () => {
    const { service, states, lifecycle } = createService();
    states.push(
      stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopping,
      ),
      stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopping,
      ),
      stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopped,
      ),
    );
    await service.stopAndWait('app-1', new AbortController().signal);
    expect(lifecycle.stop).toHaveBeenCalledWith('app-1', { reason: 'restore' });
    expect(states).toHaveLength(1);
  });

  it('fails when the stop ends in an error', async () => {
    const { service, states } = createService();
    states.push(
      stored(
        AndroidApplicationStatus.Error,
        AndroidApplicationLifecycleStage.Error,
      ),
    );
    await expect(
      service.stopAndWait('app-1', new AbortController().signal),
    ).rejects.toThrow('Stop failed.');
  });

  it('stops waiting when the signal aborts', async () => {
    const { service, states } = createService();
    states.push(
      stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopping,
      ),
    );
    const controller = new AbortController();
    const waiting = service.stopAndWait('app-1', controller.signal);
    controller.abort(new Error('cancelled'));
    await expect(waiting).rejects.toThrow('cancelled');
  });

  it("starts through the lifecycle service within the owner's open-device limit", async () => {
    const { service, states, lifecycle, limits } = createService();
    states.push({
      ...stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopped,
      ),
      ownerUserId: 'user-1',
    } as never);
    limits.openDeviceLimit.mockResolvedValue(2);

    await service.start('app-1');

    expect(limits.openDeviceLimit).toHaveBeenCalledWith('user-1');
    expect(lifecycle.startAgain).toHaveBeenCalledWith('app-1', 2);
  });

  it('does not start the device when its owner is at the open-device limit', async () => {
    const { service, states, lifecycle } = createService();
    states.push({
      ...stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopped,
      ),
      ownerUserId: 'user-1',
    } as never);
    lifecycle.startAgain.mockRejectedValueOnce(
      new ConflictException({
        code: 'open_app_quota_exceeded',
        message: 'Open device limit reached (2/2).',
      }),
    );

    await expect(service.start('app-1')).rejects.toThrow(
      'Open device limit reached (2/2).',
    );
  });

  it('does not start the device when the limit cannot be checked', async () => {
    const { service, states, lifecycle, limits } = createService();
    states.push({
      ...stored(
        AndroidApplicationStatus.Stopped,
        AndroidApplicationLifecycleStage.Stopped,
      ),
      ownerUserId: 'user-1',
    } as never);
    limits.openDeviceLimit.mockRejectedValue(new Error('web is down'));

    await expect(service.start('app-1')).rejects.toThrow('web is down');
    expect(lifecycle.startAgain).not.toHaveBeenCalled();
  });
});
