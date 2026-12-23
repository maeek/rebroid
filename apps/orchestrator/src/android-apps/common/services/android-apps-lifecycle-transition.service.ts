import {
  OPEN_MACHINE_LEDGER,
  type OpenMachineLedgerPort,
} from '../../../open-machine-ledger/contracts/open-machine-ledger.port';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { openDeviceQuotaError } from './open-device-quota';
import { AndroidApplication } from '../../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import {
  AndroidAppLifecycleJob,
  AndroidAppLifecycleJobKind,
  AndroidAppLifecycleJobStatus,
  lifecycleJobLabel,
  type AndroidAppLifecycleReservation,
} from '../../persistence/android-app-lifecycle-job.entity';
import {
  isCurrentInactiveRuntime,
  type InactivityCandidate,
} from '../utils/android-apps-inactivity.utils';
import { AndroidAppsLogService } from './android-apps-log.service';
import { AndroidAppRuntimeSnapshotsRepository } from '../../persistence/android-app-runtime-snapshots.repository';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { LifecycleJobsRepository } from '../../persistence/lifecycle-jobs.repository';
import type { AndroidApplicationLifecyclePatch } from './android-apps-state-writer.service';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../../../browser-events/contracts/change-bus.port';
import { errorBody } from '../../../common/errors/error-body';
import { settleFailure } from '../utils/application-failure';

const allowedStatusTransitions: Record<
  AndroidApplicationStatus,
  readonly AndroidApplicationStatus[]
> = {
  [AndroidApplicationStatus.Provisioning]: [
    AndroidApplicationStatus.Provisioning,
    AndroidApplicationStatus.Running,
    AndroidApplicationStatus.Stopped,
    AndroidApplicationStatus.Error,
    AndroidApplicationStatus.Removing,
  ],
  [AndroidApplicationStatus.Running]: [
    AndroidApplicationStatus.Running,
    AndroidApplicationStatus.Stopped,
    AndroidApplicationStatus.Error,
    AndroidApplicationStatus.Removing,
  ],
  [AndroidApplicationStatus.Stopped]: [
    AndroidApplicationStatus.Stopped,
    AndroidApplicationStatus.Provisioning,
    AndroidApplicationStatus.Error,
    AndroidApplicationStatus.Removing,
  ],
  [AndroidApplicationStatus.Error]: [
    AndroidApplicationStatus.Error,
    AndroidApplicationStatus.Provisioning,
    AndroidApplicationStatus.Running,
    AndroidApplicationStatus.Stopped,
    AndroidApplicationStatus.Removing,
  ],
  [AndroidApplicationStatus.Removing]: [
    AndroidApplicationStatus.Removing,
    AndroidApplicationStatus.Removed,
    AndroidApplicationStatus.Error,
  ],
  [AndroidApplicationStatus.Removed]: [AndroidApplicationStatus.Removed],
};

export class AndroidAppReservationLostError extends Error {
  constructor() {
    super('Application activation is no longer reserved.');
  }
}

type JobPayload = Record<string, unknown> | undefined;

type RuntimeConfigurationUsed = Pick<
  AndroidApplication,
  | 'containerImage'
  | 'runtimeKind'
  | 'containerArgs'
  | 'memoryLimitMb'
  | 'cpuLimitCpus'
>;

type ConfigurationPatch = Partial<
  RuntimeConfigurationUsed &
    Pick<
      AndroidApplication,
      | 'name'
      | 'containerImage'
      | 'runtimeKind'
      | 'inactivityTimeoutSeconds'
      | 'uploadedApkId'
      | 'apkFilePath'
      | 'apkOriginalName'
      | 'apkPackageName'
      | 'recreateContainerOnNextStart'
    >
>;

const openStatuses: readonly AndroidApplicationStatus[] = [
  AndroidApplicationStatus.Provisioning,
  AndroidApplicationStatus.Running,
];

@Injectable()
export class AndroidAppsLifecycleTransitionService {
  private readonly logger = new Logger(
    AndroidAppsLifecycleTransitionService.name,
  );
  constructor(
    private readonly dataSource: DataSource,
    private readonly logs: AndroidAppsLogService,
    @Inject(OPEN_MACHINE_LEDGER)
    private readonly ledger: OpenMachineLedgerPort,
    private readonly snapshots: AndroidAppRuntimeSnapshotsRepository,
    private readonly applications: AndroidApplicationsRepository,
    private readonly jobs: LifecycleJobsRepository,
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
  ) {}

  hasRecreateJob(applicationId: string) {
    return this.jobs.hasRecreate(this.dataSource.manager, applicationId);
  }

  /** Refuses while the runtime is recreated or its data is backed up. */
  async assertNoRecreation(applicationId: string) {
    this.assertRecreateNotActive(
      await this.jobs.findForApplication(
        this.dataSource.manager,
        applicationId,
      ),
    );
  }

  /**
   * Reserves a stopped app for a backup of its data. The running Backup job
   * refuses Start, Stop, configuration and profile changes and Remove until
   * the caller discards it.
   */
  reserveBackup(applicationId: string) {
    return this.transaction(async (manager) => {
      const app = await this.getApplication(manager, applicationId);
      if (
        app.status !== AndroidApplicationStatus.Stopped ||
        app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping
      ) {
        throw new ConflictException(
          errorBody(
            'application_busy',
            'Stop the app before its data is backed up.',
            { retryable: true },
          ),
        );
      }
      const existing = await this.jobs.findForApplication(
        manager,
        applicationId,
      );
      if (existing) {
        throw new ConflictException(
          errorBody(
            'application_busy',
            `Wait for the current ${lifecycleJobLabel(existing.kind)} to finish, then try again.`,
            { retryable: true },
          ),
        );
      }
      const job = await this.jobs.insertPending(manager, {
        applicationId,
        kind: AndroidAppLifecycleJobKind.Backup,
      });
      if (!(await this.jobs.claim(manager, job)))
        throw new AndroidAppReservationLostError();
      return { id: job.id, applicationId, kind: job.kind };
    });
  }

  updateConfiguration(
    applicationId: string,
    prepare: (app: AndroidApplication) => ConfigurationPatch,
  ) {
    return this.transaction(async (manager, written) => {
      const app = await this.getApplication(manager, applicationId);
      if (
        app.status === AndroidApplicationStatus.Removing ||
        app.status === AndroidApplicationStatus.Removed
      ) {
        throw new ConflictException(
          errorBody(
            'application_removing',
            'This app is being removed, so it cannot be changed.',
          ),
        );
      }
      this.assertRecreateNotActive(
        await this.jobs.findForApplication(manager, applicationId),
      );
      const patch = prepare(app);
      if (!Object.values(patch).some((value) => value !== undefined))
        return app;
      await this.applications.updateIn(manager, applicationId, patch);
      written(app);
      return this.applications.findByIdOrFailIn(manager, applicationId);
    });
  }

  async createProvisionJob(app: AndroidApplication, maxOpenApps?: number) {
    return this.transaction(async (manager, written) => {
      await this.ledger.assertOpenMachineSlot(
        manager,
        app.ownerUserId,
        maxOpenApps,
        openDeviceQuotaError,
        'feature.android',
      );
      await this.applications.saveIn(manager, app);
      written(app);
      return this.jobs.insertPending(manager, {
        applicationId: app.id,
        kind: AndroidAppLifecycleJobKind.Provision,
      });
    });
  }

  async beginJob(
    applicationId: string,
    kind: AndroidAppLifecycleJobKind,
    patch: AndroidApplicationLifecyclePatch,
    payload?: JobPayload,
    replaceExisting = false,
    maxOpenApps?: number,
  ) {
    const reservation = await this.transaction(async (manager, written) => {
      const app = await this.getApplication(manager, applicationId);

      const existing = await this.jobs.findForApplication(
        manager,
        applicationId,
      );
      this.assertRecreateNotActive(existing);
      if (
        kind === AndroidAppLifecycleJobKind.Recreate &&
        ((app.status !== AndroidApplicationStatus.Stopped &&
          app.status !== AndroidApplicationStatus.Error) ||
          app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping ||
          (existing && !existing.lastError))
      ) {
        throw new ConflictException(
          errorBody(
            'application_busy',
            'Stop the app and wait for any lifecycle operation to finish before recreating it.',
          ),
        );
      }
      if (existing && existing.kind !== kind && !replaceExisting) {
        throw new ConflictException(
          errorBody(
            'application_busy',
            `Wait for the current ${lifecycleJobLabel(existing.kind)} to finish, then try again.`,
            { retryable: true },
          ),
        );
      }
      if (
        patch.status === AndroidApplicationStatus.Provisioning &&
        !openStatuses.includes(app.status)
      ) {
        await this.ledger.assertOpenMachineSlot(
          manager,
          app.ownerUserId,
          maxOpenApps,
          openDeviceQuotaError,
          'feature.android',
        );
      }
      this.applyPatch(app, patch);

      if (existing) await this.jobs.remove(manager, existing);
      await this.applications.saveIn(manager, app);
      written(app);
      return this.jobs.insertPending(manager, {
        applicationId,
        kind,
        payloadJson: payload ? JSON.stringify(payload) : null,
      });
    });
    if (kind === AndroidAppLifecycleJobKind.Remove) {
      await this.clearSnapshot(applicationId);
    }
    this.recordLifecycle(applicationId, patch);
    return reservation;
  }

  async handoffJob(
    reservation: AndroidAppLifecycleReservation,
    nextKind: AndroidAppLifecycleJobKind,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    const { applicationId } = reservation;
    const next = await this.transaction(async (manager, written) => {
      const current = await this.jobs.findRunning(manager, reservation);
      if (!current) return null;

      const app = await this.getApplication(manager, applicationId);
      this.applyPatch(app, patch);
      await this.applications.saveIn(manager, app);
      written(app);
      await this.jobs.remove(manager, current);
      return this.jobs.insertPending(manager, {
        applicationId,
        kind: nextKind,
      });
    });
    if (next) this.recordLifecycle(applicationId, patch);
    return next;
  }

  claimJob(reservation: AndroidAppLifecycleReservation) {
    return this.jobs.claim(this.dataSource.manager, reservation);
  }

  listJobs() {
    return this.jobs.listByUpdatedAt(this.dataSource.manager);
  }

  requeueInterruptedJob(job: AndroidAppLifecycleJob) {
    return this.jobs.requeueInterrupted(this.dataSource.manager, job);
  }

  discardJob(reservation: AndroidAppLifecycleReservation) {
    return this.jobs.discard(this.dataSource.manager, reservation);
  }

  async completeRemoval(reservation: AndroidAppLifecycleReservation) {
    return this.transaction(async (manager, written) => {
      if (!(await this.jobs.deleteRunningRemoval(manager, reservation)))
        return false;
      const { applicationId } = reservation;
      const app = await this.applications.findByIdIn(manager, applicationId);
      await this.applications.deleteIn(manager, applicationId);
      if (app) written(app);
      return true;
    });
  }

  async completeJob(
    reservation: AndroidAppLifecycleReservation,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    const { applicationId } = reservation;
    const changed = await this.transaction(async (manager, written) => {
      const job = await this.jobs.findReserved(manager, reservation);
      if (!job) {
        return false;
      }

      const app = await this.getApplication(manager, applicationId);
      this.applyPatch(app, patch);
      await this.applications.saveIn(manager, app);
      written(app);
      await this.jobs.remove(manager, job);
      return true;
    });
    if (changed) {
      this.recordLifecycle(applicationId, patch);
    }
    return changed;
  }

  async failJob(
    reservation: AndroidAppLifecycleReservation,
    error: string,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    const { applicationId } = reservation;
    const changed = await this.transaction(async (manager, written) => {
      const job = await this.jobs.findRunning(manager, reservation);
      if (!job) {
        return false;
      }

      const app = await this.getApplication(manager, applicationId);
      this.applyPatch(app, patch);
      job.status = AndroidAppLifecycleJobStatus.Pending;
      job.lastError = error;
      await this.applications.saveIn(manager, app);
      written(app);
      await this.jobs.save(manager, job);
      return true;
    });
    if (changed) {
      this.recordLifecycle(applicationId, patch);
    }
    return changed;
  }

  async advanceJob(
    ...args: Parameters<AndroidAppsLifecycleTransitionService['updateProgress']>
  ) {
    if (!(await this.updateProgress(...args))) {
      throw new AndroidAppReservationLostError();
    }
  }

  async updateProgress(
    reservation: AndroidAppLifecycleReservation,
    patch: AndroidApplicationLifecyclePatch,
    configurationUsed?: RuntimeConfigurationUsed,
  ) {
    const { applicationId } = reservation;
    const changed = await this.transaction(async (manager, written) => {
      const job = await this.jobs.findRunning(manager, reservation);
      if (!job) {
        return false;
      }

      const app = await this.getApplication(manager, applicationId);
      if (
        app.status === AndroidApplicationStatus.Removing ||
        app.status === AndroidApplicationStatus.Removed ||
        app.status === AndroidApplicationStatus.Stopped
      ) {
        return false;
      }
      this.applyPatch(app, patch);
      if (configurationUsed) {
        app.recreateContainerOnNextStart =
          app.containerImage !== configurationUsed.containerImage ||
          app.runtimeKind !== configurationUsed.runtimeKind ||
          app.containerArgs !== configurationUsed.containerArgs ||
          app.memoryLimitMb !== configurationUsed.memoryLimitMb ||
          app.cpuLimitCpus !== configurationUsed.cpuLimitCpus;
      }
      await this.applications.saveIn(manager, app);
      written(app);
      return true;
    });
    if (changed) {
      this.recordLifecycle(applicationId, patch);
    }
    return changed;
  }

  async admitInactiveStop(expected: InactivityCandidate) {
    const patch = {
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
      statusMessage: 'Stopping application container.',
    };
    const admitted = await this.transaction(async (manager, written) => {
      const app = await this.applications.findByIdIn(manager, expected.id);
      // A failed job parked for review does not keep an idle device running; Stop retires it.
      if (
        !app?.containerId ||
        !isCurrentInactiveRuntime(app, expected, new Date()) ||
        (await this.jobs.hasUnfailed(manager, expected.id))
      ) {
        return null;
      }

      await this.jobs.deleteForApplication(manager, expected.id);
      await this.applications.updateIn(manager, app.id, patch);
      written(app);
      return Object.assign(app, patch);
    });
    if (admitted) {
      await this.clearSnapshot(admitted.id);
      this.recordLifecycle(admitted.id, patch);
    }
    return admitted;
  }

  async cancelActiveJob(
    applicationId: string,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    const leftRunning = await this.transaction(async (manager, written) => {
      this.assertRecreateNotActive(
        await this.jobs.findForApplication(manager, applicationId),
      );
      const app = await this.getApplication(manager, applicationId);
      const wasRunning = app.status === AndroidApplicationStatus.Running;
      this.applyPatch(app, patch);
      await this.applications.saveIn(manager, app);
      written(app);
      await this.jobs.deleteForApplication(manager, applicationId);
      return wasRunning && app.status !== AndroidApplicationStatus.Running;
    });
    if (leftRunning) await this.clearSnapshot(applicationId);
    this.recordLifecycle(applicationId, patch);
  }

  private assertRecreateNotActive(job: AndroidAppLifecycleJob | null) {
    if (job?.kind === AndroidAppLifecycleJobKind.Backup) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'The app data is being backed up. Wait for the backup to finish, then try again.',
          { retryable: true },
        ),
      );
    }
    if (job?.kind === AndroidAppLifecycleJobKind.Recreate) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'The app runtime is being recreated. Wait for it to finish, then try again.',
          { retryable: true },
        ),
      );
    }
  }

  async markState(
    applicationId: string,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    await this.transaction(async (manager, written) => {
      const app = await this.getApplication(manager, applicationId);
      this.applyPatch(app, patch);
      await this.applications.saveIn(manager, app);
      written(app);
    });
    this.recordLifecycle(applicationId, patch);
  }

  private recordLifecycle(
    applicationId: string,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    void Promise.resolve()
      .then(() => this.logs.appendLifecycle(applicationId, patch))
      .catch(() =>
        this.logger.warn(
          `Could not record lifecycle transition for ${applicationId}.`,
        ),
      );
  }

  private async clearSnapshot(applicationId: string) {
    try {
      await this.snapshots.deleteIfStale(applicationId);
    } catch {
      this.logger.warn(
        `Could not clear runtime snapshot for ${applicationId}.`,
      );
    }
  }

  private async getApplication(manager: EntityManager, applicationId: string) {
    const app = await this.applications.findByIdIn(manager, applicationId);
    if (!app) {
      throw new ConflictException(
        `Android application "${applicationId}" was not found.`,
      );
    }
    return app;
  }

  /** Browsers are told of the device that `operation` reports as written, once the transaction is saved. */
  private async transaction<T>(
    operation: (
      manager: EntityManager,
      written: (app: AndroidApplication) => void,
    ) => Promise<T>,
  ) {
    let changed: AndroidApplication | undefined;
    const result = await this.dataSource.transaction((manager) =>
      operation(manager, (app) => {
        changed = app;
      }),
    );
    if (changed) {
      const { ownerUserId } = changed;
      this.changes.publish('devices', { ownerUserId });
    }
    return result;
  }

  private applyPatch(
    app: AndroidApplication,
    patch: AndroidApplicationLifecyclePatch,
  ) {
    const nextStatus = patch.status;
    if (
      nextStatus &&
      !allowedStatusTransitions[app.status].includes(nextStatus)
    ) {
      throw new ConflictException(
        errorBody(
          'application_state_changed',
          'The app changed state while this request was processed. Refresh and try again.',
          { fromStatus: app.status, toStatus: nextStatus },
        ),
      );
    }
    Object.assign(
      app,
      patch.failure
        ? { ...patch, failure: settleFailure(patch.failure, app) }
        : patch,
    );
  }
}
