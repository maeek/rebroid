import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mapWithConcurrency } from '../../../common/map-with-concurrency';
import { getErrorMessage } from '../../../common/error-message';
import type { DeviceRuntimeState } from '../../../device-runtime/contracts/device-runtime-observation.port';
import { NetworkPolicyService } from '../../../network-policy/services/network-policy.service';
import {
  AndroidApplication,
  AndroidApplicationFailure,
} from '../../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { ListAndroidApplicationsDto } from '../dto/list-android-applications.dto';
import { assertRunningApplication } from '../utils/running-application';
import { shouldReconcileContainerState } from '../utils/android-apps-state.utils';
import { AndroidAppsProvisioningTrackerService } from './android-apps-provisioning-tracker.service';
import { AndroidAppsQueryService } from './android-apps-query.service';
import { AndroidAppsStateWriter } from './android-apps-state-writer.service';
import { AndroidAppsStatusService } from './android-apps-status.service';
import {
  applicationFailure,
  failureStatusMessage,
  isFailedStart,
  runtimeExitFailureCode,
  settleFailure,
} from '../utils/application-failure';
import {
  DEVICE_RUNTIME_OBSERVATION,
  type DeviceRuntimeObservationPort,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import { deviceRuntimeRef } from '../utils/device-runtime-ref';

const MAX_RECONCILIATION_CONCURRENCY = 4;

export type AndroidAppRuntimeReconciliationOutcome =
  'updated' | 'unchanged' | 'unavailable';

export type AndroidAppRuntimeReconciliationResult = {
  application: AndroidApplication;
  outcome: AndroidAppRuntimeReconciliationOutcome;
  message?: string;
};

@Injectable()
export class AndroidAppsRuntimeStateReconciler {
  private readonly logger = new Logger(AndroidAppsRuntimeStateReconciler.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(DEVICE_RUNTIME_OBSERVATION)
    private readonly runtimes: DeviceRuntimeObservationPort,
    private readonly networkPolicy: NetworkPolicyService,
    private readonly status: AndroidAppsStatusService,
    private readonly queries: AndroidAppsQueryService,
    private readonly writer: AndroidAppsStateWriter,
    private readonly tracker: AndroidAppsProvisioningTrackerService,
  ) {}

  async reconcileById(id: string) {
    return this.reconcileOne(await this.queries.getStored(id));
  }

  async requireRunningById(id: string) {
    const app = await this.reconcileById(id);
    assertRunningApplication(app);
    return app;
  }

  async reconcileBeforeStop(id: string) {
    const app = await this.queries.getStored(id);
    const result = await this.reconcileOneWithResult(app, { afterDrain: true });
    return result.application;
  }

  async reconcileResultById(id: string) {
    return this.reconcileOneWithResult(await this.queries.getStored(id));
  }

  async reconcileManyWithResults(query: ListAndroidApplicationsDto) {
    const apps = await this.queries.listStoredEntities(query);
    return mapWithConcurrency(apps, MAX_RECONCILIATION_CONCURRENCY, (app) =>
      this.reconcileOneWithResult(app),
    );
  }

  async reconcileOne(app: AndroidApplication) {
    return (await this.reconcileOneWithResult(app)).application;
  }

  async reconcileOneWithResult(
    app: AndroidApplication,
    { afterDrain = false } = {},
  ): Promise<AndroidAppRuntimeReconciliationResult> {
    if (!afterDrain && this.tracker.isCancelled(app.id)) {
      return {
        application: this.status.decorateApplication(app),
        outcome: 'unchanged',
      };
    }
    const previous = { ...app };
    if (
      !app.containerId &&
      (app.status === AndroidApplicationStatus.Running ||
        (app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping &&
          this.isStoppingStateStale(app)))
    ) {
      this.clearMissingRuntime(app);
      return this.persistReconciledRuntime(previous, app, afterDrain);
    }
    if (
      !app.containerId ||
      (!afterDrain && !shouldReconcileContainerState(app))
    ) {
      return {
        application: this.status.decorateApplication(app),
        outcome: 'unchanged',
      };
    }

    let runtimeState: DeviceRuntimeState;
    try {
      runtimeState = await this.runtimes.observe(
        deviceRuntimeRef(app, app.containerId),
      );
    } catch (error) {
      const message = `Could not inspect container state: ${getErrorMessage(error)}`;
      this.logger.warn(`${message} (${app.id})`);
      return {
        application: this.status.decorateApplication(app),
        outcome: 'unavailable',
        message,
      };
    }

    this.reconcileRuntimeState(app, runtimeState);
    return this.persistReconciledRuntime(previous, app, afterDrain);
  }

  private async persistReconciledRuntime(
    previous: AndroidApplication,
    app: AndroidApplication,
    afterDrain: boolean,
  ): Promise<AndroidAppRuntimeReconciliationResult> {
    if (
      this.reconciliationFingerprint(previous) ===
      this.reconciliationFingerprint(app)
    ) {
      return {
        application: this.status.decorateApplication(app),
        outcome: 'unchanged',
      };
    }
    if (
      (!afterDrain && this.tracker.isCancelled(app.id)) ||
      !(await this.writer.saveReconciledRuntime(previous, app))
    ) {
      return {
        application: await this.queries.getStored(app.id),
        outcome: 'unchanged',
      };
    }
    if (previous.containerId && !app.containerId) {
      await this.networkPolicy.remove(app, previous.containerId);
    }
    return {
      application: this.status.decorateApplication(app),
      outcome: 'updated',
    };
  }

  private reconcileRuntimeState(
    app: AndroidApplication,
    runtimeState: DeviceRuntimeState,
  ) {
    if (app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping) {
      if (this.isStoppingStateStale(app)) {
        this.recoverStaleStoppingState(app, runtimeState);
      }
      return;
    }

    if (runtimeState.exists && runtimeState.running) {
      return this.reconcileRunningContainer(app);
    }

    if (!runtimeState.exists) {
      return this.clearMissingRuntime(app);
    }
    return this.reconcileStoppedContainer(app, runtimeState);
  }

  private clearMissingRuntime(app: AndroidApplication) {
    app.containerId = null;
    if (app.status !== AndroidApplicationStatus.Error) {
      app.status = AndroidApplicationStatus.Stopped;
      app.lifecycleStage = AndroidApplicationLifecycleStage.Stopped;
      app.statusMessage =
        'Managed container was removed. A new container will be created on start.';
      app.failure = null;
      app.lastStoppedAt = new Date();
    }
  }

  private reconcileRunningContainer(app: AndroidApplication) {
    if (
      app.status !== AndroidApplicationStatus.Stopped &&
      app.status !== AndroidApplicationStatus.Error
    ) {
      return;
    }
    if (
      app.status === AndroidApplicationStatus.Error &&
      isFailedStart(app.failure)
    )
      return;

    app.status = AndroidApplicationStatus.Running;
    app.lifecycleStage = AndroidApplicationLifecycleStage.Ready;
    app.statusMessage =
      'Runtime container is running. State recovered from Docker.';
    app.failure = null;
    app.lastStartedAt = app.lastStartedAt ?? new Date();
  }

  private reconcileStoppedContainer(
    app: AndroidApplication,
    runtimeState: DeviceRuntimeState,
  ) {
    if (app.status !== AndroidApplicationStatus.Running) {
      return;
    }
    this.logger.warn(
      `Managed container stopped for ${app.id}: ${JSON.stringify(runtimeState)}`,
    );
    if (runtimeState.exitCode === 0) {
      this.markStopped(
        app,
        runtimeState,
        this.status.stoppedStatusMessage(app),
      );
      return;
    }

    this.markRuntimeError(
      app,
      applicationFailure(
        runtimeExitFailureCode(runtimeState, false),
        'runtime',
        this.status.containerExitedMessage(app, runtimeState),
        runtimeState.exitCode ?? null,
      ),
    );
  }

  private markStopped(
    app: AndroidApplication,
    runtimeState: DeviceRuntimeState,
    message: string,
  ) {
    app.status = AndroidApplicationStatus.Stopped;
    app.lifecycleStage = AndroidApplicationLifecycleStage.Stopped;
    app.statusMessage = message;
    app.failure = null;
    app.lastStoppedAt = runtimeState.finishedAt
      ? new Date(runtimeState.finishedAt)
      : new Date();
  }

  private markRuntimeError(
    app: AndroidApplication,
    failure: AndroidApplicationFailure,
  ) {
    app.failure = settleFailure(failure, app);
    app.status = AndroidApplicationStatus.Error;
    app.lifecycleStage = AndroidApplicationLifecycleStage.Error;
    app.statusMessage = failureStatusMessage(failure.operation);
    app.lastStoppedAt = new Date();
  }

  private recoverStaleStoppingState(
    app: AndroidApplication,
    runtimeState: DeviceRuntimeState,
  ) {
    this.logger.warn(
      `Recovering stale stopping state for ${app.id} from Docker runtime state.`,
    );

    if (runtimeState.exists && runtimeState.running) {
      app.statusMessage =
        'Stop did not complete. Runtime container is still running.';
      if (isFailedStart(app.failure)) {
        app.status = AndroidApplicationStatus.Error;
        app.lifecycleStage = AndroidApplicationLifecycleStage.Error;
        return;
      }
      app.status = AndroidApplicationStatus.Running;
      app.lifecycleStage = AndroidApplicationLifecycleStage.Ready;
      app.failure = null;
      return;
    }

    if (!runtimeState.exists) {
      app.containerId = null;
    }
    this.markStopped(app, runtimeState, this.status.stoppedStatusMessage(app));
  }

  private isStoppingStateStale(app: AndroidApplication) {
    const timeoutMs =
      this.config.getOrThrow<number>('app.docker.stoppingStaleTimeoutSeconds') *
      1000;
    return Date.now() - app.updatedAt.getTime() >= timeoutMs;
  }

  private reconciliationFingerprint(app: AndroidApplication) {
    return JSON.stringify({
      containerId: app.containerId,
      status: app.status,
      lifecycleStage: app.lifecycleStage,
      statusMessage: app.statusMessage,
      failure: app.failure?.occurredAt ?? null,
      lastStartedAt: app.lastStartedAt?.toISOString() ?? null,
      lastStoppedAt: app.lastStoppedAt?.toISOString() ?? null,
    });
  }
}
