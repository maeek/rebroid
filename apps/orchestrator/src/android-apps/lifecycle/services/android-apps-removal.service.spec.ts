import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AndroidAppsProvisioningTrackerService } from '../../common/services/android-apps-provisioning-tracker.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import {
  AndroidAppLifecycleJobKind,
  type AndroidAppLifecycleReservation,
} from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsRemovalService } from './android-apps-removal.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

describe('AndroidAppsRemovalService', () => {
  const applicationId = 'app-1';
  const events: string[] = [];
  let runner: LifecycleBackgroundJobRunner;
  let app: Record<string, unknown>;
  const transitions = {
    assertNoRecreation: vi.fn(),
    beginJob: vi.fn(),
    claimJob: vi.fn(),
    completeRemoval: vi.fn(),
    failJob: vi.fn(),
  };
  const cleanup = { cleanup: vi.fn() };
  const logs = { append: vi.fn(), remove: vi.fn() };
  let service: AndroidAppsRemovalService;

  const reservation = (
    id: string,
    kind = AndroidAppLifecycleJobKind.Start,
  ): AndroidAppLifecycleReservation => ({ id, applicationId, kind });

  const settled = async () => {
    while (runner.hasWork(applicationId))
      await new Promise((resolve) => setImmediate(resolve));
  };

  beforeEach(() => {
    vi.resetAllMocks();
    events.length = 0;
    app = {
      id: applicationId,
      status: AndroidApplicationStatus.Running,
      removeDataOnRemoval: false,
      containerId: 'container',
    };
    runner = new LifecycleBackgroundJobRunner(
      { maxConcurrentJobs: 4 } as never,
      new AndroidAppsProvisioningTrackerService(),
    );
    transitions.beginJob.mockImplementation(async () => {
      events.push('reserve removal');
      return reservation('remove', AndroidAppLifecycleJobKind.Remove);
    });
    transitions.claimJob.mockImplementation(async () => {
      events.push('claim');
      return true;
    });
    transitions.completeRemoval.mockImplementation(async () => {
      events.push('complete');
      return true;
    });
    cleanup.cleanup.mockImplementation(async () => {
      events.push('cleanup');
    });
    logs.append.mockResolvedValue(undefined);
    logs.remove.mockResolvedValue(undefined);
    service = new AndroidAppsRemovalService(
      runner,
      cleanup as never,
      logs as never,
      { getStored: async () => ({ ...app }) } as never,
      transitions as never,
    );
  });

  it('drains a running job and withdraws queued work before reserving and cleaning up', async () => {
    const started = deferred();
    const release = deferred();
    runner.schedule(reservation('start'), async () => {
      events.push('start begins');
      started.resolve();
      await release.promise;
      events.push('start ends');
    });
    runner.schedule(reservation('queued'), async () => {
      events.push('queued runs');
    });
    await started.promise;

    const request = service.request(applicationId, { removeData: true });
    await new Promise((resolve) => setImmediate(resolve));
    expect(transitions.beginJob).not.toHaveBeenCalled();
    expect(cleanup.cleanup).not.toHaveBeenCalled();

    release.resolve();
    await expect(request).resolves.toEqual({
      id: applicationId,
      deleted: false,
      cleanupQueued: true,
      removedData: true,
    });
    await settled();

    expect(events).toEqual([
      'start begins',
      'start ends',
      'reserve removal',
      'claim',
      'cleanup',
      'complete',
    ]);
    expect(transitions.beginJob).toHaveBeenCalledWith(
      applicationId,
      AndroidAppLifecycleJobKind.Remove,
      expect.objectContaining({
        status: AndroidApplicationStatus.Removing,
        removeDataOnRemoval: true,
      }),
      { removeData: true },
      true,
    );
    expect(logs.remove).toHaveBeenCalledWith(applicationId);
  });

  it('cleans up nothing when the removal reservation is no longer current', async () => {
    transitions.claimJob.mockResolvedValue(false);
    await service.request(applicationId, {});
    await settled();
    expect(cleanup.cleanup).not.toHaveBeenCalled();
    expect(transitions.completeRemoval).not.toHaveBeenCalled();
  });

  it('keeps lifecycle logs when the reservation changed during cleanup', async () => {
    transitions.completeRemoval.mockResolvedValue(false);
    await service.request(applicationId, { removeData: false });
    await settled();
    expect(cleanup.cleanup).toHaveBeenCalledWith(
      expect.objectContaining({ id: applicationId }),
      false,
    );
    expect(logs.remove).not.toHaveBeenCalled();
  });

  it('joins a removal in progress only with the same data option', async () => {
    const release = deferred();
    app = {
      ...app,
      status: AndroidApplicationStatus.Removing,
      removeDataOnRemoval: true,
    };
    runner.schedule(
      reservation('remove', AndroidAppLifecycleJobKind.Remove),
      () => release.promise,
    );

    await expect(
      service.request(applicationId, { removeData: false }),
    ).rejects.toMatchObject({ response: { code: 'application_busy' } });
    await expect(
      service.request(applicationId, { removeData: true }),
    ).resolves.toMatchObject({ cleanupQueued: true, removedData: true });
    expect(transitions.beginJob).not.toHaveBeenCalled();

    release.resolve();
    await settled();
  });

  it('refuses removal while a recreation is active', async () => {
    transitions.assertNoRecreation.mockRejectedValue(new Error('recreating'));
    await expect(service.request(applicationId, {})).rejects.toThrow(
      'recreating',
    );
    expect(transitions.beginJob).not.toHaveBeenCalled();
  });
});
