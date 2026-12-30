import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  DEVICE_RUNTIME_LIFECYCLE,
  type DeviceRuntimeLifecyclePort,
} from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import { getErrorMessage } from '../../../common/error-message';
import type { ApplicationFailureOperation } from '../../contracts/application-failure';
import {
  applicationFailure,
  failureStatusMessage,
  isFailedStart,
} from '../../common/utils/application-failure';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { AndroidAppsApkInstallLifecycleService } from '../../provisioning/services/android-apps-apk-install-lifecycle.service';
import { AndroidAppsProvisioningService } from '../../provisioning/services/android-apps-provisioning.service';
import {
  AndroidAppLifecycleJob,
  AndroidAppLifecycleJobKind,
} from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsRemovalService } from './android-apps-removal.service';
import { AndroidAppsStartLifecycleService } from './android-apps-start-lifecycle.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';

@Injectable()
export class AndroidAppsLifecycleRecoveryService implements OnModuleInit {
  private readonly logger = new Logger(
    AndroidAppsLifecycleRecoveryService.name,
  );

  constructor(
    private readonly applications: AndroidApplicationsRepository,
    private readonly apkInstall: AndroidAppsApkInstallLifecycleService,
    private readonly backgroundJobs: LifecycleBackgroundJobRunner,
    private readonly provisioning: AndroidAppsProvisioningService,
    private readonly removal: AndroidAppsRemovalService,
    private readonly startLifecycle: AndroidAppsStartLifecycleService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
    @Inject(DEVICE_RUNTIME_LIFECYCLE)
    private readonly containers: DeviceRuntimeLifecyclePort,
  ) {}

  onModuleInit() {
    return this.recover().catch((error) => {
      this.logger.warn(
        `Could not recover interrupted application jobs: ${getErrorMessage(error)}`,
      );
    });
  }

  async recover() {
    const activeJobs = await this.transitions.listJobs();
    const reservedApplicationIds = new Set(
      activeJobs.map((job) => job.applicationId),
    );

    for (const job of activeJobs) {
      const app = await this.applications.findById(job.applicationId);
      if (!app || app.status === AndroidApplicationStatus.Removed) {
        await this.transitions.discardJob(job);
        continue;
      }
      if (job.kind === AndroidAppLifecycleJobKind.Backup) {
        // A backup of an older release held its stopped device, and ended with the restart.
        await this.transitions.discardJob(job);
        continue;
      }
      if (job.lastError && this.keepsParkedFailure(app)) {
        // A failed operation parks its job with the error until the next
        // command replaces it. Its failure is already recorded on the app.
        continue;
      }
      if (job.kind === AndroidAppLifecycleJobKind.Recreate) {
        const patch = interruptedPatch(
          'recreate',
          'Runtime recreation was interrupted by an orchestrator restart.',
        );
        await this.transitions.completeJob(job, patch);
        await this.stopUnpreparedRuntime(app, patch);
        continue;
      }
      if (!this.matchesPersistedState(app, job.kind)) {
        await this.failInconsistentJob(app, job, jobOperations[job.kind]);
        continue;
      }
      if (await this.transitions.requeueInterruptedJob(job)) this.resume(job);
    }

    for (const app of await this.applications.findAll()) {
      if (
        !reservedApplicationIds.has(app.id) &&
        this.requiresLifecycleJob(app)
      ) {
        const patch = interruptedPatch(
          orphanedOperation(app),
          'The lifecycle reservation was missing during startup recovery.',
        );
        await this.transitions.markState(app.id, patch);
        await this.stopUnpreparedRuntime(app, patch);
      }
    }
  }

  private resume(job: AndroidAppLifecycleJob) {
    this.logger.warn(
      `Resuming persisted ${job.kind} lifecycle job for ${job.applicationId}.`,
    );
    if (job.kind === AndroidAppLifecycleJobKind.Remove) {
      this.removal.resume(job);
      return;
    }

    if (job.kind === AndroidAppLifecycleJobKind.Provision) {
      this.backgroundJobs.schedule(job, () => this.provisioning.provision(job));
      return;
    }
    if (job.kind === AndroidAppLifecycleJobKind.Start) {
      this.backgroundJobs.schedule(job, () =>
        this.startLifecycle.startInBackground(job),
      );
      return;
    }
    this.apkInstall.resume(job);
  }

  private matchesPersistedState(
    app: AndroidApplication,
    kind: AndroidAppLifecycleJobKind,
  ) {
    if (kind === AndroidAppLifecycleJobKind.Remove) {
      return app.status === AndroidApplicationStatus.Removing;
    }
    if (kind === AndroidAppLifecycleJobKind.InstallApk) {
      return (
        app.status === AndroidApplicationStatus.Running &&
        app.lifecycleStage === AndroidApplicationLifecycleStage.ApkInstalling
      );
    }
    return app.status === AndroidApplicationStatus.Provisioning;
  }

  private requiresLifecycleJob(app: AndroidApplication) {
    return (
      app.status === AndroidApplicationStatus.Provisioning ||
      app.status === AndroidApplicationStatus.Removing ||
      (app.status === AndroidApplicationStatus.Running &&
        app.lifecycleStage === AndroidApplicationLifecycleStage.ApkInstalling)
    );
  }

  private keepsParkedFailure(app: AndroidApplication) {
    return (
      app.status === AndroidApplicationStatus.Error ||
      app.lifecycleStage === AndroidApplicationLifecycleStage.Error
    );
  }

  private async failInconsistentJob(
    app: AndroidApplication,
    job: AndroidAppLifecycleJob,
    operation: ApplicationFailureOperation,
  ) {
    const technical = `Persisted ${job.kind} job did not match application state ${app.status}/${app.lifecycleStage} after a restart.`;
    this.logger.warn(`${technical} (${app.id})`);
    const patch = interruptedPatch(operation, technical);
    await this.transitions.completeJob(job, patch);
    await this.stopUnpreparedRuntime(app, patch);
  }

  /** A start cut short by a restart may have left Android running without readiness or its ADB guard. */
  private async stopUnpreparedRuntime(
    app: AndroidApplication,
    patch: ReturnType<typeof interruptedPatch>,
  ) {
    if (!app.containerId || !isFailedStart(patch.failure)) return;
    try {
      await this.containers.stopContainer(app.containerId, 10);
    } catch (error) {
      this.logger.warn(
        `Could not stop the interrupted runtime of ${app.id}: ${getErrorMessage(error)}`,
      );
    }
  }
}

const jobOperations: Record<
  Exclude<AndroidAppLifecycleJobKind, AndroidAppLifecycleJobKind.Backup>,
  ApplicationFailureOperation
> = {
  [AndroidAppLifecycleJobKind.Provision]: 'provision',
  [AndroidAppLifecycleJobKind.Start]: 'start',
  [AndroidAppLifecycleJobKind.Recreate]: 'recreate',
  [AndroidAppLifecycleJobKind.InstallApk]: 'install_apk',
  [AndroidAppLifecycleJobKind.Remove]: 'remove',
};

const orphanedOperation = (
  app: AndroidApplication,
): ApplicationFailureOperation => {
  if (app.status === AndroidApplicationStatus.Removing) return 'remove';
  if (app.lifecycleStage === AndroidApplicationLifecycleStage.ApkInstalling) {
    return 'install_apk';
  }
  return app.provisioningCompletedAt ? 'start' : 'provision';
};

const interruptedPatch = (
  operation: ApplicationFailureOperation,
  technical: string,
) => ({
  status: AndroidApplicationStatus.Error,
  lifecycleStage: AndroidApplicationLifecycleStage.Error,
  statusMessage: failureStatusMessage(operation),
  failure: applicationFailure('lifecycle_interrupted', operation, technical),
});
