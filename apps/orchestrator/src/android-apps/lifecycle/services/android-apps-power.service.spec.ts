import { deviceLedger } from '../../testing/device-ledger';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../../instance-admission/instance-admission.service';
import { Logger } from '@nestjs/common';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidAppsRemovalCleanupService } from './android-apps-removal-cleanup.service';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import { SerializedSqliteDataSource } from '../../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../../database/migrations';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsRuntimeOperationGate } from '../../common/services/android-apps-runtime-operation-gate.service';
import { AndroidAppsProvisioningTrackerService } from '../../common/services/android-apps-provisioning-tracker.service';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { AndroidAppsRuntimeActivationService } from '../../provisioning/services/android-apps-runtime-activation.service';
import { AndroidAppLifecycleJob } from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { LifecycleJobsRepository } from '../../persistence/lifecycle-jobs.repository';
import { AndroidAppsLifecycleService } from './android-apps-lifecycle.service';
import { AndroidAppsPowerService } from './android-apps-power.service';
import { AndroidAppsStartLifecycleService } from './android-apps-start-lifecycle.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';

const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

describe.each([false, true])('cleanup on stop %s', (removeRuntimeOnStop) => {
  it('drains container creation before Stop and fences callbacks from the old Start', async () => {
    const db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [AndroidApplication, AndroidAppLifecycleJob],
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    const creating = deferred();
    const releaseCreate = deferred();
    const stopping = deferred();
    const startingAgain = deferred();
    const releaseRestart = deferred();
    const ready = deferred();
    let stop: Promise<unknown> | undefined;
    try {
      const apps = db.getRepository(AndroidApplication);
      const app = await apps.save(
        apps.create({
          name: 'Fixture',
          containerImage: 'fixture',
          containerName: 'fixture',
          networkName: 'fixture',
          volumeName: 'fixture-data',
          profileMode: ApplicationProfileMode.Persistent,
          networkPolicyEnabled: false,
          networkPolicyAllowCidrs: '[]',
          savedProfilesJson: '[]',
          status: AndroidApplicationStatus.Stopped,
          lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
        }),
      );
      const logs = {
        append: jest.fn(),
        appendLifecycle: jest.fn(
          (_id: string, patch: Partial<AndroidApplication>) => {
            if (patch.lifecycleStage === AndroidApplicationLifecycleStage.Ready)
              ready.release();
          },
        ),
      };
      const transitions = new AndroidAppsLifecycleTransitionService(
        db,
        logs as never,
        deviceLedger({ isEnabled: () => true }),
        { deleteIfStale: jest.fn() } as never,
        new AndroidApplicationsRepository(apps),
        new LifecycleJobsRepository(),
        { publish: jest.fn() },
      );
      const tracker = new AndroidAppsProvisioningTrackerService();
      const cancel = tracker.cancel.bind(tracker);
      jest.spyOn(tracker, 'cancel').mockImplementation((id) => {
        cancel(id);
        stopping.release();
      });
      const queries = {
        getStored: (id: string) => apps.findOneByOrFail({ id }),
        decorate: (stored: AndroidApplication) => stored,
      };
      const runner = new LifecycleBackgroundJobRunner(
        { maxConcurrentJobs: 1 } as never,
        tracker,
      );
      const docker = {
        startContainer: jest.fn(async () => {
          startingAgain.release();
          await releaseRestart.promise;
        }),
        stopContainer: jest.fn(),
        removeContainer: jest.fn(),
        removeNetwork: jest.fn(),
        findRuntimeId: jest.fn(async () => null),
      };
      const cleanup = new AndroidAppsRemovalCleanupService(
        docker as never,
        docker as never,
        {} as never,
        {} as never,
        { remove: jest.fn(), removeStartupGuard: jest.fn() } as never,
        {} as never,
        { releaseSessionsForApp: async () => {} } as never,
        new AndroidAppsPolicyGate(),
        docker as never,
      );
      const createApplicationContainer = jest.fn(async () => {
        creating.release();
        await releaseCreate.promise;
        return { id: 'container-created-during-stop' };
      });
      const activation = new AndroidAppsRuntimeActivationService(
        {} as never,
        docker as never,
        { createApplicationContainer } as never,
        { imageExists: async () => true } as never,
        { engineSummary: async () => ({}) } as never,
        { shouldPrepareRemoteAccess: () => false } as never,
        {
          attachRuntimeSupport: jest.fn(),
          createRuntimeBoundary: jest.fn(),
          deviceFixedIp: jest.fn().mockResolvedValue(null),
          startWithPolicy: (
            _app: AndroidApplication,
            start: () => Promise<void>,
          ) => start(),
        } as never,
        transitions,
        tracker,
        logs as never,
        {
          resolve: async () => ({
            rendering: null,
            security: { profile: 'privileged', cgroupnsMode: 'private' },
          }),
          removeIfConfigurationChanged: async () => false,
          explainDeviceError: (error: unknown) => error,
        } as never,
        { prepare: jest.fn() } as never,
        { observe: jest.fn() } as never,
      );
      const apk = { launchInstalledApk: jest.fn() };
      const startWorker = new AndroidAppsStartLifecycleService(
        activation,
        {} as never,
        {} as never,
        apk as never,
        transitions,
        tracker,
        logs as never,
        queries as never,
      );
      const prepareRuntimeProfile = jest.fn();
      const power = new AndroidAppsPowerService(
        docker as never,
        apk as never,
        runner,
        logs as never,
        queries as never,
        {
          reconcileBeforeStop: queries.getStored,
          reconcileResultById: async (id: string) => ({
            application: await queries.getStored(id),
            outcome: 'unchanged',
          }),
        } as never,
        cleanup,
        {
          prepareRuntimeProfile,
          prepareRuntimeDefaults: jest.fn(),
          prepareFailedContainerForRestart: jest.fn(),
          prepareContainerForRecreationOnStart: jest.fn(),
        } as never,
        startWorker,
        transitions,
        {} as never,
        { getSettings: async () => ({ removeRuntimeOnStop }) } as never,
        docker as never,
        new FakeHostDisk(),
      );
      const commands = new AndroidAppsLifecycleService(
        {} as never,
        power,
        {} as never,
        new AndroidAppsRuntimeOperationGate(queries as never, docker as never),
        new InstanceAdmissionService(),
        new FakeHostDisk(),
      );

      await commands.start(app.id);
      await creating.promise;
      expect(prepareRuntimeProfile).toHaveBeenCalledWith(
        expect.objectContaining({ id: app.id }),
        {},
      );
      const [first] = await transitions.listJobs();
      stop = commands.stop(app.id);
      await stopping.promise;
      expect(docker.stopContainer).not.toHaveBeenCalled();
      await expect(commands.start(app.id)).rejects.toThrow(
        'Another command for this app',
      );
      releaseCreate.release();
      if (removeRuntimeOnStop) {
        docker.removeNetwork.mockRejectedValueOnce(new Error('network busy'));
        // Stop answers once the app is stopping; Docker work and its failure follow in the background.
        await expect(stop).resolves.toMatchObject({
          lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
        });
        await runner.settled(app.id);
        await expect(queries.getStored(app.id)).resolves.toMatchObject({
          status: AndroidApplicationStatus.Error,
          containerId: null,
        });
        expect(docker.removeContainer).toHaveBeenCalledWith(
          'container-created-during-stop',
          {
            applicationId: app.id,
            force: false,
            removeVolumes: true,
          },
        );
        stop = commands.stop(app.id);
      }
      await expect(stop).resolves.toMatchObject({
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
      });
      await runner.settled(app.id);
      await expect(queries.getStored(app.id)).resolves.toMatchObject({
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
      });
      expect(docker.stopContainer).toHaveBeenCalledWith(
        'container-created-during-stop',
        0,
      );
      expect(docker.startContainer).not.toHaveBeenCalled();
      expect(docker.removeContainer).toHaveBeenCalledTimes(
        removeRuntimeOnStop ? 1 : 0,
      );
      if (removeRuntimeOnStop) {
        expect(docker.removeNetwork).toHaveBeenLastCalledWith(
          app.networkName,
          app.id,
        );
        createApplicationContainer.mockResolvedValueOnce({
          id: 'replacement-container',
        });
      } else {
        expect(docker.removeNetwork).not.toHaveBeenCalled();
      }

      await commands.start(app.id);
      await startingAgain.promise;
      expect(createApplicationContainer).toHaveBeenCalledTimes(
        removeRuntimeOnStop ? 2 : 1,
      );
      expect(createApplicationContainer).toHaveBeenLastCalledWith(
        expect.objectContaining({
          volumeName: 'fixture-data',
          persistentData: true,
        }),
      );
      const [second] = await transitions.listJobs();
      expect(second.id).not.toBe(first.id);
      await expect(
        transitions.updateProgress(first, { statusMessage: 'Late update' }),
      ).resolves.toBe(false);
      await expect(
        transitions.completeJob(first, {
          status: AndroidApplicationStatus.Error,
        }),
      ).resolves.toBe(false);
      expect((await transitions.listJobs())[0].id).toBe(second.id);
      releaseRestart.release();
      await ready.promise;
      expect((await queries.getStored(app.id)).status).toBe(
        AndroidApplicationStatus.Running,
      );
    } finally {
      releaseCreate.release();
      releaseRestart.release();
      await stop?.catch(() => undefined);
      await db.destroy();
    }
  });
});

describe('background stop', () => {
  const setup = (stopContainer: jest.Mock) => {
    let stored = {
      id: 'app-1',
      status: AndroidApplicationStatus.Running,
      lifecycleStage: AndroidApplicationLifecycleStage.Ready,
      containerId: 'container-1',
      containerName: 'fixture',
      recreateContainerOnNextStart: false,
    } as AndroidApplication;
    const apply = async (_id: string, patch: Partial<AndroidApplication>) => {
      stored = { ...stored, ...patch } as AndroidApplication;
    };
    const queries = {
      getStored: jest.fn(async () => ({ ...stored }) as AndroidApplication),
      decorate: (app: AndroidApplication) => app,
    };
    const transitions = {
      assertNoRecreation: jest.fn(),
      cancelActiveJob: jest.fn(apply),
      markState: jest.fn(apply),
    };
    const runner = new LifecycleBackgroundJobRunner(
      { maxConcurrentJobs: 1 } as never,
      new AndroidAppsProvisioningTrackerService(),
    );
    const power = new AndroidAppsPowerService(
      { stopContainer } as never,
      {} as never,
      runner,
      { append: jest.fn() } as never,
      queries as never,
      { reconcileBeforeStop: queries.getStored } as never,
      { releaseDisplaySessions: jest.fn() } as never,
      { recoverAfterFailedStop: jest.fn(async () => false) } as never,
      {} as never,
      transitions as never,
      {} as never,
      { getSettings: async () => ({ removeRuntimeOnStop: false }) } as never,
      { findRuntimeId: jest.fn() } as never,
      new FakeHostDisk(),
    );
    return { power, runner, transitions, current: () => stored };
  };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('answers once the app is stopping and finishes the Docker stop in the background', async () => {
    const docker = deferred();
    const stopContainer = jest.fn<Promise<void>, [string, number]>(
      () => docker.promise,
    );
    const { power, runner, transitions, current } = setup(stopContainer);

    await expect(power.stop('app-1')).resolves.toMatchObject({
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
    });
    expect(runner.hasWork('app-1')).toBe(true);
    // A repeated Stop reports progress instead of waiting for Docker.
    await expect(power.stop('app-1')).resolves.toMatchObject({
      lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
    });
    expect(transitions.cancelActiveJob).toHaveBeenCalledTimes(1);

    docker.release();
    await runner.settled('app-1');
    expect(stopContainer).toHaveBeenCalledTimes(1);
    expect(stopContainer).toHaveBeenCalledWith('container-1', 0);
    expect(current()).toMatchObject({
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
    });
  });

  it('records a background stop that Docker refuses on the app', async () => {
    const { power, runner, current } = setup(
      jest.fn().mockRejectedValue(new Error('engine timeout')),
    );

    await power.stop('app-1');
    await runner.settled('app-1');
    expect(current()).toMatchObject({
      status: AndroidApplicationStatus.Error,
      lifecycleStage: AndroidApplicationLifecycleStage.Error,
      containerId: 'container-1',
      failure: expect.objectContaining({ retryable: true }),
    });
    // The failed stop no longer blocks the next attempt.
    expect(runner.hasWork('app-1')).toBe(false);
  });
});

describe('starting on a full disk', () => {
  const setup = (status: AndroidApplicationStatus) => {
    const app = { id: 'app-1', status } as AndroidApplication;
    const begun = new Error('The start went on.');
    const prepareRuntimeProfile = jest.fn().mockRejectedValue(begun);
    const disk = new FakeHostDisk();
    disk.full = true;
    const power = new AndroidAppsPowerService(
      {} as never,
      {} as never,
      { hasWork: () => false } as never,
      {} as never,
      { decorate: (value: AndroidApplication) => value } as never,
      {
        reconcileResultById: async () => ({
          application: app,
          outcome: 'unchanged',
        }),
      } as never,
      {} as never,
      { prepareRuntimeProfile } as never,
      {} as never,
      { hasRecreateJob: async () => false } as never,
      { assertEnabled: jest.fn() } as never,
      {} as never,
      {} as never,
      disk,
    );
    return { power, app, prepareRuntimeProfile, begun };
  };

  it('refuses a stopped device before it changes anything', async () => {
    const { power, prepareRuntimeProfile } = setup(
      AndroidApplicationStatus.Stopped,
    );
    await expect(power.start('app-1')).rejects.toEqual(diskLowRefusal);
    expect(prepareRuntimeProfile).not.toHaveBeenCalled();
  });

  it('goes on with one that ran before Rebroid stopped it', async () => {
    const { power, begun } = setup(AndroidApplicationStatus.Stopped);
    await expect(
      power.start('app-1', {}, undefined, { ranBefore: true }),
    ).rejects.toBe(begun);
  });

  it('answers a start of a device that runs', async () => {
    const { power, app } = setup(AndroidApplicationStatus.Running);
    await expect(power.start('app-1')).resolves.toBe(app);
  });
});
