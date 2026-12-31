import { describe, it, expect, vi } from 'vitest';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import {
  AndroidAppLifecycleJobKind,
  AndroidAppLifecycleJobStatus,
} from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsLifecycleRecoveryService } from './android-apps-lifecycle-recovery.service';

describe('AndroidAppsLifecycleRecoveryService', () => {
  const createService = (
    apps: Record<string, unknown>[],
    activeJobs: Record<string, unknown>[] = [],
  ) => {
    const applications = {
      findById: vi.fn(async (id) => apps.find((app) => app.id === id) ?? null),
      findAll: vi.fn(async () => apps),
    };
    const apkInstall = { resume: vi.fn() };
    const backgroundJobs = { schedule: vi.fn() };
    const provisioning = { provision: vi.fn() };
    const removal = { resume: vi.fn() };
    const startLifecycle = { startInBackground: vi.fn() };
    const transitions = {
      listJobs: vi.fn(async () => activeJobs),
      requeueInterruptedJob: vi.fn().mockResolvedValue(true),
      discardJob: vi.fn(),
      completeJob: vi.fn().mockResolvedValue(true),
      markState: vi.fn().mockResolvedValue(undefined),
    };
    const containers = { stopContainer: vi.fn() };
    const service = new AndroidAppsLifecycleRecoveryService(
      applications as never,
      apkInstall as never,
      backgroundJobs as never,
      provisioning as never,
      removal as never,
      startLifecycle as never,
      transitions as never,
      containers as never,
    );
    return {
      containers,
      apkInstall,
      backgroundJobs,
      removal,
      service,
      transitions,
    };
  };

  it('resumes the exact persisted operation without inferring another kind', async () => {
    const app = {
      id: 'app-1',
      status: AndroidApplicationStatus.Provisioning,
      lifecycleStage: AndroidApplicationLifecycleStage.ContainerStarting,
    };
    const job = {
      applicationId: 'app-1',
      kind: AndroidAppLifecycleJobKind.Start,
      status: AndroidAppLifecycleJobStatus.Running,
      payloadJson: null,
    };
    const { backgroundJobs, service, transitions } = createService(
      [app],
      [job],
    );

    await service.recover();

    expect(transitions.requeueInterruptedJob).toHaveBeenCalledWith(job);
    expect(backgroundJobs.schedule).toHaveBeenCalledWith(
      job,
      expect.any(Function),
    );
  });

  it('discards a backup reservation left by a restart and leaves the stopped app alone', async () => {
    const app = {
      id: 'app-1',
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
    };
    const job = {
      id: 'job-1',
      applicationId: 'app-1',
      kind: AndroidAppLifecycleJobKind.Backup,
      status: AndroidAppLifecycleJobStatus.Running,
      payloadJson: null,
      lastError: null,
    };
    const { backgroundJobs, service, transitions } = createService(
      [app],
      [job],
    );

    await service.recover();

    expect(transitions.discardJob).toHaveBeenCalledWith(job);
    expect(transitions.requeueInterruptedJob).not.toHaveBeenCalled();
    expect(transitions.completeJob).not.toHaveBeenCalled();
    expect(transitions.markState).not.toHaveBeenCalled();
    expect(backgroundJobs.schedule).not.toHaveBeenCalled();
  });

  it('marks orphaned background state as an error instead of guessing work', async () => {
    const app = {
      id: 'app-1',
      status: AndroidApplicationStatus.Provisioning,
      lifecycleStage: AndroidApplicationLifecycleStage.ImageChecking,
    };
    const { backgroundJobs, service, transitions } = createService([app]);

    await service.recover();

    expect(backgroundJobs.schedule).not.toHaveBeenCalled();
    expect(transitions.markState).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ status: AndroidApplicationStatus.Error }),
    );
  });

  it('terminalizes a reservation that disagrees with stored state', async () => {
    const app = {
      id: 'app-1',
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
    };
    const job = {
      applicationId: 'app-1',
      kind: AndroidAppLifecycleJobKind.InstallApk,
      status: AndroidAppLifecycleJobStatus.Pending,
      payloadJson: null,
    };
    const { service, transitions } = createService([app], [job]);

    await service.recover();

    expect(transitions.completeJob).toHaveBeenCalledWith(
      job,
      expect.objectContaining({ status: AndroidApplicationStatus.Error }),
    );
  });

  it('resumes a removal that paused after cleanup failures', async () => {
    const app = {
      id: 'app-1',
      status: AndroidApplicationStatus.Removing,
      lifecycleStage: AndroidApplicationLifecycleStage.Removing,
    };
    const job = {
      applicationId: 'app-1',
      kind: AndroidAppLifecycleJobKind.Remove,
      status: AndroidAppLifecycleJobStatus.Pending,
      lastError: 'Volume is busy.',
      payloadJson: null,
    };
    const { removal, service, transitions } = createService([app], [job]);

    await service.recover();

    expect(transitions.requeueInterruptedJob).toHaveBeenCalledWith(job);
    expect(removal.resume).toHaveBeenCalledWith(job);
  });

  it('records an interrupted operation with its kind instead of internal state', async () => {
    const app = {
      id: 'app-1',
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
    };
    const job = {
      applicationId: 'app-1',
      kind: AndroidAppLifecycleJobKind.Start,
      status: AndroidAppLifecycleJobStatus.Running,
      lastError: null,
      payloadJson: null,
    };
    const { service, transitions } = createService([app], [job]);

    await service.recover();

    expect(transitions.completeJob).toHaveBeenCalledWith(
      job,
      expect.objectContaining({
        statusMessage: 'Start failed.',
        failure: expect.objectContaining({
          code: 'lifecycle_interrupted',
          operation: 'start',
        }),
      }),
    );
  });

  it('stops the container of a start interrupted by a restart, but not of other interrupted work', async () => {
    const apps = [
      {
        id: 'orphaned-start',
        containerId: 'started-container',
        status: AndroidApplicationStatus.Provisioning,
        lifecycleStage: AndroidApplicationLifecycleStage.AndroidBooting,
        provisioningCompletedAt: new Date(),
      },
      {
        id: 'recreating',
        containerId: 'replacement-container',
        status: AndroidApplicationStatus.Provisioning,
        lifecycleStage: AndroidApplicationLifecycleStage.AndroidBooting,
      },
      {
        id: 'installing',
        containerId: 'installing-container',
        status: AndroidApplicationStatus.Running,
        lifecycleStage: AndroidApplicationLifecycleStage.ApkInstalling,
      },
    ];
    const { containers, service } = createService(apps, [
      {
        applicationId: 'recreating',
        kind: AndroidAppLifecycleJobKind.Recreate,
        status: AndroidAppLifecycleJobStatus.Running,
        payloadJson: null,
      },
    ]);
    containers.stopContainer.mockRejectedValueOnce(new Error('engine busy'));

    await service.recover();

    expect(containers.stopContainer.mock.calls).toEqual([
      ['replacement-container', 10],
      ['started-container', 10],
    ]);
  });
});
