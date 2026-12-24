import { ConflictException } from '@nestjs/common';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import { AndroidAppLifecycleJobKind } from '../../persistence/android-app-lifecycle-job.entity';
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

const createService = () => {
  const states: ReturnType<typeof stored>[] = [];
  const lifecycle = {
    stop: jest.fn(async () => ({})),
    startAgain: jest.fn(async () => ({})),
  };
  const queries = {
    getStored: jest.fn(async () =>
      states.length > 1 ? states.shift()! : states[0],
    ),
  };
  const limits = {
    openDeviceLimit: jest.fn(
      async (): Promise<number | undefined> => undefined,
    ),
  };
  const reservation = {
    id: 'job-1',
    applicationId: 'app-1',
    kind: AndroidAppLifecycleJobKind.Backup,
  };
  const transitions = {
    reserveBackup: jest.fn(async () => reservation),
    discardJob: jest.fn(async () => undefined),
  };
  const applications = {
    findAll: jest.fn(async () => [
      {
        id: '98a530d6-1b2c-4e5f-8a9b-0c1d2e3f4a5b',
        name: 'Phone',
        ownerUserId: 'user-1',
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
        containerImage: 'redroid/redroid:14',
        networkName: 'rebroid-net-98a530d61b2c',
        volumeName: 'rebroid-data-98a530d61b2c-default',
        profileMode: ApplicationProfileMode.Persistent,
        profileName: null,
        savedProfilesJson: '[]',
      },
      {
        id: 'removed',
        status: AndroidApplicationStatus.Removing,
      },
    ]),
  };
  const config = { getOrThrow: () => 'rebroid' };
  const service = new AndroidAppsBackupService(
    applications as never,
    config as never,
    lifecycle as never,
    queries as never,
    transitions as never,
    limits,
    { pollIntervalMs: 1, stopTimeoutMs: 30_000 },
  );
  return { service, states, lifecycle, transitions, reservation, limits };
};

describe('AndroidAppsBackupService', () => {
  it('lists devices that are not being removed with their persistent volumes', async () => {
    const { service } = createService();
    await expect(service.listDevices()).resolves.toEqual([
      {
        id: '98a530d6-1b2c-4e5f-8a9b-0c1d2e3f4a5b',
        name: 'Phone',
        ownerUserId: 'user-1',
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
        containerImage: 'redroid/redroid:14',
        persistentVolumes: [
          {
            volumeName: 'rebroid-data-98a530d61b2c-default',
            profiles: ['default'],
            active: true,
          },
        ],
      },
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
    expect(lifecycle.stop).toHaveBeenCalledWith('app-1', { reason: 'backup' });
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

  it('releases the backup reservation after the operation succeeds or fails', async () => {
    const { service, transitions, reservation } = createService();
    await expect(
      service.withBackupReservation('app-1', async () => 'copied'),
    ).resolves.toBe('copied');
    await expect(
      service.withBackupReservation('app-1', async () => {
        throw new Error('copy failed');
      }),
    ).rejects.toThrow('copy failed');
    expect(transitions.discardJob).toHaveBeenCalledTimes(2);
    expect(transitions.discardJob).toHaveBeenCalledWith(reservation);
  });

  it('does not run the operation when the device cannot be reserved', async () => {
    const { service, transitions } = createService();
    transitions.reserveBackup.mockRejectedValueOnce(new ConflictException());
    const operation = jest.fn();
    await expect(
      service.withBackupReservation('app-1', operation),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(operation).not.toHaveBeenCalled();
    expect(transitions.discardJob).not.toHaveBeenCalled();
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
