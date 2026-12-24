import { randomUUID } from 'node:crypto';
import { requiresFirewallPolicy } from '../../../network-policy/contracts/firewall-policy-requirement';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DEVICE_RUNTIME_LIFECYCLE,
  type DeviceRuntimeLifecyclePort,
} from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import {
  DEVICE_RUNTIME_LOOKUP,
  type DeviceRuntimeLookupPort,
} from '../../../device-runtime/contracts/device-runtime-lookup.port';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../../host-disk/contracts/host-disk.port';
import { SettingsService } from '../../../settings/settings.service';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import {
  isCurrentInactiveRuntime,
  type InactivityCandidate,
} from '../../common/utils/android-apps-inactivity.utils';
import { stoppedStatusMessage } from '../../common/utils/android-apps-status-message.utils';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { AndroidAppsProvisioningApkService } from '../../provisioning/services/android-apps-provisioning-apk.service';
import type { StartAndroidDevice } from '@rebroid/core/contracts/android-devices';
import { AndroidAppLifecycleJobKind } from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsRemovalCleanupService } from './android-apps-removal-cleanup.service';
import { AndroidAppsRuntimePreparationService } from './android-apps-runtime-preparation.service';
import { AndroidAppsStartLifecycleService } from './android-apps-start-lifecycle.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { errorBody } from '../../../common/errors/error-body';
import {
  failureFromError,
  failureStatusMessage,
} from '../../common/utils/application-failure';

type StopOptions = {
  reason?: string;
  details?: Record<string, unknown>;
  /** Removes the container and per-device network after the stop, whatever the setting says. */
  removeRuntime?: boolean;
};

@Injectable()
export class AndroidAppsPowerService {
  private readonly logger = new Logger(AndroidAppsPowerService.name);
  /** Apps whose stop is finishing in the background. */
  private readonly stopping = new Set<string>();

  constructor(
    @Inject(DEVICE_RUNTIME_LIFECYCLE)
    private readonly lifecycle: DeviceRuntimeLifecyclePort,
    private readonly apkProvisioning: AndroidAppsProvisioningApkService,
    private readonly backgroundJobs: LifecycleBackgroundJobRunner,
    private readonly logs: AndroidAppsLogService,
    private readonly queries: AndroidAppsQueryService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly cleanup: AndroidAppsRemovalCleanupService,
    private readonly runtimePreparation: AndroidAppsRuntimePreparationService,
    private readonly startLifecycle: AndroidAppsStartLifecycleService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    @Inject(DEVICE_RUNTIME_LOOKUP)
    private readonly runtimeLookup: DeviceRuntimeLookupPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
  ) {}

  async start(
    id: string,
    dto: StartAndroidDevice & {
      expectedProfile?: Required<StartAndroidDevice>;
    } = {},
    maxOpenApps?: number,
    { ranBefore = false }: { ranBefore?: boolean } = {},
  ) {
    const { application: app, outcome } =
      await this.reconciler.reconcileResultById(id);
    if (outcome === 'unavailable') {
      throw new ServiceUnavailableException(
        errorBody(
          'container_engine_unavailable',
          'Could not verify the current app container with Docker. Check the Docker connection and try again.',
          { retryable: true },
        ),
      );
    }
    this.assertRunnable(app);
    // The lifecycle command gate excludes profile switches until this start is reserved.
    if (
      dto.expectedProfile &&
      (dto.expectedProfile.profileMode !== app.profileMode ||
        dto.expectedProfile.profileName !== (app.profileName || 'default'))
    ) {
      throw new ConflictException(
        errorBody(
          'application_state_changed',
          'Application profile changed before the workflow could start it.',
        ),
      );
    }
    if (requiresFirewallPolicy(app)) {
      this.features.assertEnabled('feature.firewall');
    }

    if (
      app.status === AndroidApplicationStatus.Removing ||
      app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping
    ) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'Wait for the current stop or removal to finish before starting the app.',
          { retryable: true },
        ),
      );
    }
    if (
      this.backgroundJobs.hasWork(id) ||
      (await this.transitions.hasRecreateJob(id))
    ) {
      return this.queries.decorate(app);
    }
    if (app.status === AndroidApplicationStatus.Provisioning) {
      const recovered =
        await this.runtimePreparation.recoverStaleProvisioningForStart(app);
      if (!recovered) return this.queries.decorate(app);
    }
    if (app.status === AndroidApplicationStatus.Running) {
      if (app.apkFilePath) await this.apkProvisioning.launchInstalledApk(app);
      return this.queries.decorate(app);
    }

    if (!ranBefore) await this.disk.assertRoom();
    await this.runtimePreparation.prepareRuntimeProfile(app, dto);
    await this.runtimePreparation.prepareRuntimeDefaults(app);
    await this.runtimePreparation.prepareFailedContainerForRestart(app);
    await this.runtimePreparation.prepareContainerForRecreationOnStart(app);

    const patch = {
      status: AndroidApplicationStatus.Provisioning,
      lifecycleStage: AndroidApplicationLifecycleStage.ContainerStarting,
      statusMessage: 'Starting application container.',
      failure: null,
      provisioningStartedAt: new Date(),
      provisioningCompletedAt: null,
    };
    await this.backgroundJobs.submit(
      this.transitions.beginJob(
        id,
        AndroidAppLifecycleJobKind.Start,
        patch,
        undefined,
        true,
        maxOpenApps,
      ),
      (reservation) => this.startLifecycle.startInBackground(reservation),
    );
    Object.assign(app, patch);
    await this.logs.append(id, 'Start requested', {
      profileMode: app.profileMode,
      profileName: app.profileName,
      existingContainerId: app.containerId,
      image: app.containerImage,
    });
    return this.queries.decorate(app);
  }

  async recreate(id: string, maxOpenApps?: number) {
    const app = await this.reconciler.reconcileById(id);
    if (this.backgroundJobs.hasWork(id)) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'Wait for the active application job to finish before recreating the runtime.',
          { retryable: true },
        ),
      );
    }
    if (requiresFirewallPolicy(app)) {
      this.features.assertEnabled('feature.firewall');
    }

    await this.backgroundJobs.submit(
      this.transitions.beginJob(
        id,
        AndroidAppLifecycleJobKind.Recreate,
        {
          status: AndroidApplicationStatus.Provisioning,
          lifecycleStage: AndroidApplicationLifecycleStage.ContainerStarting,
          statusMessage: 'Recreating the application container and network.',
          failure: null,
          provisioningStartedAt: new Date(),
          provisioningCompletedAt: null,
        },
        undefined,
        true,
        maxOpenApps,
      ),
      (reservation) => this.startLifecycle.startInBackground(reservation),
    );
    return this.queries.getStored(id);
  }

  async stop(id: string, options: StopOptions = {}) {
    const stored = await this.queries.getStored(id);
    if (
      stored.status === AndroidApplicationStatus.Removing ||
      stored.status === AndroidApplicationStatus.Removed
    ) {
      throw new ConflictException(
        errorBody(
          'application_removing',
          'This app is being removed, so it cannot be stopped.',
        ),
      );
    }
    await this.transitions.assertNoRecreation(id);
    // A repeated Stop reports the stop in progress instead of waiting for it.
    if (this.stopping.has(id)) return this.queries.decorate(stored);
    // Draining admitted work and recording the stopping state stay in this
    // request; the Docker stop and cleanup finish in the background so a slow
    // engine never holds the caller. The stopping state refuses Start, and the
    // tracked job holds off profile changes, recreation and removal until it ends.
    const app = await this.backgroundJobs.interrupt(id, () =>
      this.beginStop(id),
    );
    this.stopping.add(id);
    this.backgroundJobs.track(id, `stop:${randomUUID()}`, () =>
      this.completeStop(app, options).finally(() => this.stopping.delete(id)),
    );
    return this.queries.decorate(app);
  }

  /**
   * Stops the device and waits for the background stop to finish. Rejects when the stop or its cleanup failed,
   * so a caller such as turning Android off can report it and try again.
   */
  async stopAndSettle(id: string, options: StopOptions = {}) {
    await this.stop(id, options);
    await this.backgroundJobs.settled(id);
    const app = await this.queries.getStored(id);
    if (app.lifecycleStage !== AndroidApplicationLifecycleStage.Stopped)
      throw new ConflictException(
        errorBody(
          'application_state_changed',
          `${app.name} did not stop. Check its logs, then try again.`,
          { retryable: true },
        ),
      );
    return app;
  }

  async stopIfInactive(candidate: InactivityCandidate) {
    if (this.backgroundJobs.hasWork(candidate.id)) return;
    const app = await this.queries.getStored(candidate.id);
    if (!isCurrentInactiveRuntime(app, candidate, new Date())) return;

    // Retain reconciliation for containers stopped or removed outside Rebroid.
    await this.reconciler.reconcileOneWithResult(app, { afterDrain: true });
    const admitted = await this.transitions.admitInactiveStop(candidate);
    if (!admitted) return;
    await this.finishStop(admitted, {
      reason: 'inactivity_timeout',
      details: {
        inactivityTimeoutSeconds: admitted.inactivityTimeoutSeconds,
        lastScrcpyActivityAt:
          admitted.lastScrcpyActivityAt?.toISOString() ?? null,
        lastStartedAt: admitted.lastStartedAt?.toISOString() ?? null,
      },
    });
  }

  private async beginStop(id: string) {
    const app = await this.reconciler.reconcileBeforeStop(id);
    const needsDiscovery =
      !app.containerId &&
      (app.status === AndroidApplicationStatus.Provisioning ||
        app.status === AndroidApplicationStatus.Error ||
        app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping);
    const stoppingPatch = {
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
      statusMessage: 'Stopping application container.',
      containerId: app.containerId,
    };
    await this.transitions.cancelActiveJob(id, stoppingPatch);
    Object.assign(app, stoppingPatch);
    if (needsDiscovery) {
      const runtimeId = await this.runtimeLookup.findRuntimeId(
        app.containerName,
        id,
      );
      if (runtimeId) {
        app.containerId = runtimeId;
        await this.transitions.markState(id, { containerId: runtimeId });
      }
    }
    return app;
  }

  private async completeStop(app: AndroidApplication, options: StopOptions) {
    try {
      await this.finishStop(app, options);
    } catch (error) {
      // Nobody waits on this request any more, so the failure must reach stored state.
      const current = await this.queries.getStored(app.id).catch(() => null);
      if (
        current?.lifecycleStage === AndroidApplicationLifecycleStage.Stopping
      ) {
        await this.transitions.markState(app.id, {
          status: AndroidApplicationStatus.Error,
          lifecycleStage: AndroidApplicationLifecycleStage.Error,
          statusMessage: failureStatusMessage('stop'),
          failure: { ...failureFromError(error, 'stop'), retryable: true },
          containerId: app.containerId,
        });
      }
      throw error;
    }
  }

  private async finishStop(app: AndroidApplication, options: StopOptions) {
    const { id } = app;
    try {
      await this.logs.append(id, 'Stop requested', {
        containerId: app.containerId,
        reason: options.reason ?? 'user_request',
        ...(options.details ?? {}),
      });
    } catch {
      this.logger.warn(`Could not record Stop request for ${id}.`);
    }

    if (app.containerId) {
      try {
        await this.lifecycle.stopContainer(app.containerId, 0);
      } catch (error) {
        if (
          !(await this.runtimePreparation.recoverAfterFailedStop(app, error))
        ) {
          throw error;
        }
      }
    }
    await this.cleanup.releaseDisplaySessions(id, 'stopping');
    try {
      if (
        options.removeRuntime ||
        (await this.settings.getSettings()).removeRuntimeOnStop
      ) {
        await this.cleanup.removeStoppedRuntime(app);
        app.recreateContainerOnNextStart = false;
      } else if (app.recreateContainerOnNextStart && app.containerId) {
        await this.runtimePreparation.removeManagedContainer(app);
        app.recreateContainerOnNextStart = false;
      }
    } catch (error) {
      await this.transitions.markState(id, {
        status: AndroidApplicationStatus.Error,
        lifecycleStage: AndroidApplicationLifecycleStage.Error,
        statusMessage: failureStatusMessage('stop'),
        failure: {
          ...failureFromError(error, 'stop'),
          code: 'cleanup_failed',
          retryable: true,
        },
        lastStoppedAt: new Date(),
        containerId: app.containerId,
        ...(!app.containerId && { appliedRendering: null }),
      });
      throw error;
    }

    await this.transitions.markState(id, {
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
      statusMessage: stoppedStatusMessage(app),
      failure: null,
      lastStoppedAt: new Date(),
      containerId: app.containerId,
      ...(!app.containerId && { appliedRendering: null }),
      recreateContainerOnNextStart: app.recreateContainerOnNextStart,
    });
    await this.logs.append(id, 'Application stopped', {
      containerId: app.containerId,
      recreateContainerOnNextStart: app.recreateContainerOnNextStart,
    });
  }

  private assertRunnable(app: AndroidApplication) {
    if (app.status === AndroidApplicationStatus.Removed) {
      throw new ConflictException(
        errorBody('application_removing', 'Removed apps cannot be started.'),
      );
    }
  }
}
