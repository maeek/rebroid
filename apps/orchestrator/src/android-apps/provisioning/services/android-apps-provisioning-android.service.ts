import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { getErrorMessage } from '../../../common/error-message';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import {
  DEVICE_GUEST_SHELL,
  type DeviceGuestShellPort,
} from '../../../device-runtime/contracts/device-guest-shell.port';
import {
  DEVICE_RUNTIME_LIFECYCLE,
  type DeviceRuntimeLifecyclePort,
} from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import {
  RUNTIME_ERROR_CLASSIFIER,
  type RuntimeErrorClassifierPort,
} from '../../../device-runtime/contracts/runtime-error-classifier.port';
import {
  DOCKER_SIDECAR_NETWORK,
  type DockerSidecarAttachmentTimings,
  type DockerSidecarNetworkAttachment,
  type DockerSidecarNetworkPort,
} from '../../../docker/contracts/docker-sidecar-network.port';
import {
  ADB_TARGET_PREPARATION,
  type AdbTargetPreparationPort,
} from '../../../display-sidecar-adb/contracts/adb-target-preparation.port';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsTcpAdbService } from '../../common/services/android-apps-tcp-adb.service';
import { AndroidAppsProvisioningTrackerService } from '../../common/services/android-apps-provisioning-tracker.service';
import { AndroidAppsViewerNetworkService } from '../../viewer/services/android-apps-viewer-network.service';
import { isRedroidRuntime } from '@rebroid/core/android/redroid-runtime';
import {
  androidBootDiagnosticSummary,
  androidBootProbeCommand,
  truncateDiagnosticText,
} from '../utils/android-apps-android-provisioning.utils';
import {
  bootCheckIntervalMs,
  decideAndroidBootObservation,
  type BootObservationState,
  type BootPropertySample,
} from '../utils/android-boot-observation';
import { AndroidBootProbeReporter } from './android-boot-probe-reporter';
import { pauseWithinDeadline } from '../utils/deadline-pause';
import { AndroidBootOperationTimer } from '../utils/android-boot-operation-timer';
import {
  androidBootEventCommand,
  parseAndroidBootEvents,
} from '../utils/android-boot-events';
import {
  ApplicationFailureError,
  runtimeExitFailureCode,
} from '../../common/utils/application-failure';
import {
  DEVICE_RUNTIME_OBSERVATION,
  type DeviceRuntimeObservationPort,
  type DeviceRuntimeState,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import { deviceRuntimeRef } from '../../common/utils/device-runtime-ref';
import {
  adbGuestGuardPartial,
  adbGuestGuardPartialLog,
} from '../../common/utils/android-adb-guest-guard';

const adbSetupObservationTtlMs = 3_000;
const bootDiagnosticTimeoutMs = 5_000;
const bootEventTimeoutMs = 2_000;
const adbPollIntervalMs = 1_000;

type SidecarAttachment = DockerSidecarNetworkAttachment;
type ProvisioningAdbObservation = Awaited<
  ReturnType<AndroidAppsViewerNetworkService['observeProvisioningAdbTarget']>
>;
type AdbPurpose = 'interactive' | 'transport';

type AdbSetup = {
  generation: number;
  observation: ProvisioningAdbObservation;
  attachment: SidecarAttachment;
  expiresAt: number;
};

type NotReadyBootSample = {
  startedAt?: string | null;
  sample: BootPropertySample;
};

/** One boot observation's fixed inputs. */
type BootProbe = {
  app: AndroidApplication & { containerId: string };
  signal: AbortSignal;
  deadline: OperationDeadline;
  bootStartedAt: number;
  command: string[];
  reporter: AndroidBootProbeReporter;
};

type BootEventObservation = {
  applicationId: string;
  containerId: string;
  reservationId: string;
  bootObservationId: string;
  startedAtMs: number;
  readySampleSettledAtMs: number;
  lastNotReadySample: BootPropertySample | null;
  readySample: BootPropertySample;
};

type PreparedNetworkAttachment = {
  reservationId: string;
  containerId: string;
  networkName: string;
  expiresAt: number;
  attachment: SidecarAttachment;
};

type RemoteAccessTimings = {
  propertySetupMs: number;
  networkAttachmentMs: number;
  networkAttachment: DockerSidecarAttachmentTimings;
  adbProbeMs: number;
  adbProbeAttempts: number;
};

@Injectable()
export class AndroidAppsProvisioningAndroidService {
  private readonly logger = new Logger(
    AndroidAppsProvisioningAndroidService.name,
  );
  private bootEventReadPending = false;

  constructor(
    @Inject(DEVICE_GUEST_SHELL)
    private readonly guest: DeviceGuestShellPort,
    @Inject(DEVICE_RUNTIME_LIFECYCLE)
    private readonly lifecycle: DeviceRuntimeLifecyclePort,
    @Inject(RUNTIME_ERROR_CLASSIFIER)
    private readonly runtimeErrors: RuntimeErrorClassifierPort,
    @Inject(DOCKER_SIDECAR_NETWORK)
    private readonly sidecar: DockerSidecarNetworkPort,
    private readonly logs: AndroidAppsLogService,
    private readonly tracker: AndroidAppsProvisioningTrackerService,
    private readonly viewerNetwork: AndroidAppsViewerNetworkService,
    private readonly config: ConfigService,
    private readonly tcpAdb: AndroidAppsTcpAdbService,
    @Inject(DEVICE_RUNTIME_OBSERVATION)
    private readonly runtimes: DeviceRuntimeObservationPort,
    @Inject(ADB_TARGET_PREPARATION)
    private readonly adbTargets: AdbTargetPreparationPort,
  ) {}

  async prepareRuntime(
    app: AndroidApplication,
    reservationId: string,
    beforeRemoteAccess: () => Promise<void>,
  ) {
    // startWithPolicy has completed. Drain both branches before releasing the
    // reservation, including boot failure and cancellation during attachment.
    const bootStartedAt = performance.now();
    const observeBootSettlement = (outcome: 'fulfilled' | 'rejected') => {
      const settledAt = performance.now();
      // Record before joining attachment, without adding persistence to readiness.
      this.logger.log({
        event: 'android_boot_observation_settled',
        reservationId,
        applicationId: app.id,
        containerId: app.containerId,
        outcome,
        settledAt: new Date().toISOString(),
        elapsedMs: Math.round(settledAt - bootStartedAt),
      });
      return settledAt;
    };
    const [boot, attachment] = await Promise.allSettled([
      this.waitForAndroidBoot(app, reservationId).then(
        (observation) => ({
          observation,
          settledAt: observeBootSettlement('fulfilled'),
        }),
        (error: unknown) => {
          observeBootSettlement('rejected');
          throw error;
        },
      ),
      this.prepareNetworkAttachment(app, reservationId),
    ]);
    this.tracker.ensureActive(app.id);
    if (boot.status === 'rejected') throw boot.reason;
    if (attachment.status === 'rejected') throw attachment.reason;
    await beforeRemoteAccess();
    this.tracker.ensureActive(app.id);
    await this.prepareRemoteAccess(
      app,
      reservationId,
      attachment.value,
      boot.value.settledAt,
    );
    if (boot.value.observation) {
      this.scheduleBootEventRead(boot.value.observation);
    }
  }

  async waitForAndroidBoot(app: AndroidApplication, reservationId?: string) {
    this.assertContainerId(app);
    return this.tracker.withCancellation(app.id, (signal) =>
      this.observeAndroidBoot(app, signal, reservationId),
    );
  }

  private async observeAndroidBoot(
    app: AndroidApplication & { containerId: string },
    signal: AbortSignal,
    reservationId?: string,
  ) {
    const timeoutMs =
      this.config.getOrThrow<number>('app.redroid.bootTimeoutSeconds') * 1000;
    const deadline = new OperationDeadline(timeoutMs);
    const bootStartedAt = performance.now();
    const bootObservationId = randomUUID();
    const probe: BootProbe = {
      app,
      signal,
      deadline,
      bootStartedAt,
      command: androidBootProbeCommand(
        app.adbPort,
        this.config.getOrThrow<boolean>('app.redroid.privileged'),
      ),
      reporter: new AndroidBootProbeReporter(this.logger, bootStartedAt, {
        applicationId: app.id,
        containerId: app.containerId,
        reservationId: reservationId ?? null,
        bootObservationId,
      }),
    };
    let observationState: BootObservationState = {
      lastProbe: 'Android boot readiness was not reported.',
      probeIntervalMs: bootCheckIntervalMs,
      runtimeFailures: 0,
      propertyFailures: 0,
      guestShellObserved: false,
    };
    let nextProbeAt = performance.now();
    let lastNotReady: NotReadyBootSample | undefined;

    while (deadline.remainingMs() > 0) {
      this.tracker.ensureActive(app.id);
      signal.throwIfAborted();
      const sample = await this.sampleAndroidBoot(
        probe,
        nextProbeAt,
        observationState.guestShellObserved,
      );
      this.tracker.ensureActive(app.id);
      signal.throwIfAborted();
      const decision = decideAndroidBootObservation({
        state: observationState,
        runtime: sample.runtime,
        properties: sample.properties,
        deadlineExpired: deadline.remainingMs() === 0,
        isRetryableError: (error) => this.isRetryableBootObservation(error),
      });
      if (decision.kind === 'runtime-exited') {
        throw this.androidBootExitedError(decision.runtime);
      }
      if (decision.kind === 'deadline-expired') break;
      if (decision.kind === 'failed') throw decision.error;

      if (decision.kind === 'ready') {
        probe.reporter.guestShellAvailable();
        return this.completeAndroidBoot(probe, {
          reservationId,
          bootObservationId,
          lastProbe: decision.state.lastProbe,
          startedAt: decision.startedAt,
          readySample: decision.sample,
          readySampleSettledAtMs: sample.propertySettledAtMs,
          lastNotReady,
        });
      }
      if (decision.kind === 'not-ready') {
        probe.reporter.guestShellAvailable();
        lastNotReady = {
          startedAt: decision.startedAt,
          sample: decision.sample,
        };
      } else if (
        decision.kind === 'retry-properties' &&
        decision.initialGuestShellUnavailable
      ) {
        probe.reporter.guestShellUnavailable();
      }
      observationState = decision.state;
      if (decision.kind !== 'wait') {
        nextProbeAt = performance.now() + observationState.probeIntervalMs;
      }
      await pauseWithinDeadline(deadline, bootCheckIntervalMs, signal);
    }

    throw await this.androidBootTimeoutError(
      app,
      signal,
      timeoutMs,
      observationState.lastProbe,
    );
  }

  /** Observes the runtime and, when due, the guest boot properties together. */
  private async sampleAndroidBoot(
    { app, signal, deadline, bootStartedAt, command, reporter }: BootProbe,
    nextProbeAt: number,
    guestShellObserved: boolean,
  ) {
    const observationDeadline = new OperationDeadline(
      Math.min(10_000, deadline.remainingMs()),
    );
    const observationStartedAt = performance.now();
    const propertyTimer =
      observationStartedAt >= nextProbeAt
        ? new AndroidBootOperationTimer(bootStartedAt)
        : undefined;
    const runtimeTimer = new AndroidBootOperationTimer(bootStartedAt);
    let propertySettledAtMs = 0;
    const [probeResult, runtime] = await Promise.allSettled([
      propertyTimer?.run((onDispatched) =>
        this.guest
          .runWithOutput(app.containerId, command, {
            deadline: observationDeadline,
            signal,
            onDispatched,
          })
          .finally(() => {
            propertySettledAtMs = Date.now();
          }),
      ),
      runtimeTimer.run((onDispatched) =>
        this.runtimes.observe(deviceRuntimeRef(app, app.containerId), {
          deadline: observationDeadline,
          signal,
          onDispatched,
        }),
      ),
    ]);
    const properties = reporter.record({
      observationStartedAt,
      probeResult,
      propertyTimer,
      runtime,
      runtimeTimer,
      guestShellObserved,
      cancelled: signal.aborted,
    });
    return { runtime, properties, propertySettledAtMs };
  }

  /** Records boot completion and returns the boot events worth reading later. */
  private async completeAndroidBoot(
    { app, signal }: BootProbe,
    ready: {
      reservationId?: string;
      bootObservationId: string;
      lastProbe: string;
      startedAt?: string | null;
      readySample: BootPropertySample;
      readySampleSettledAtMs: number;
      lastNotReady?: NotReadyBootSample;
    },
  ): Promise<BootEventObservation | undefined> {
    const { reservationId, readySample, readySampleSettledAtMs } = ready;
    const lastNotReadySample =
      ready.lastNotReady?.startedAt === ready.startedAt
        ? (ready.lastNotReady?.sample ?? null)
        : null;
    await this.logs.append(app.id, 'Android boot completed', {
      probe: ready.lastProbe,
      containerId: app.containerId,
      reservationId: reservationId ?? null,
      bootObservationId: ready.bootObservationId,
      lastNotReadySample,
      readySample,
    });
    this.tracker.ensureActive(app.id);
    signal.throwIfAborted();
    const startedAtMs = ready.startedAt
      ? Date.parse(ready.startedAt)
      : Number.NaN;
    if (
      !reservationId ||
      !(startedAtMs > 0) ||
      !(startedAtMs < readySampleSettledAtMs) ||
      !this.config.get<boolean>('app.redroid.collectBootEvents')
    ) {
      return undefined;
    }
    return {
      applicationId: app.id,
      containerId: app.containerId,
      reservationId,
      bootObservationId: ready.bootObservationId,
      startedAtMs,
      readySampleSettledAtMs,
      lastNotReadySample,
      readySample,
    };
  }

  private async androidBootTimeoutError(
    app: AndroidApplication,
    signal: AbortSignal,
    timeoutMs: number,
    lastProbe: string,
  ) {
    this.tracker.ensureActive(app.id);
    signal.throwIfAborted();
    const diagnostics = await this.collectBootDiagnostics(app, signal);
    this.tracker.ensureActive(app.id);
    signal.throwIfAborted();
    await this.logs.append(app.id, 'Android boot diagnostics', diagnostics);
    return new Error(
      [
        `Timed out waiting for Android to finish booting after ${timeoutMs / 1000}s.`,
        `Last probe: ${lastProbe}`,
        diagnostics.summary ? `Diagnostics: ${diagnostics.summary}` : null,
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  private scheduleBootEventRead(observation: BootEventObservation) {
    if (this.bootEventReadPending) return;
    this.bootEventReadPending = true;
    setImmediate(() => {
      void this.collectBootEvents(observation).finally(() => {
        this.bootEventReadPending = false;
      });
    }).unref();
  }

  private async collectBootEvents(observation: BootEventObservation) {
    const { startedAtMs, readySampleSettledAtMs, ...identityAndSamples } =
      observation;
    const details = {
      event: 'android_boot_guest_events',
      ...identityAndSamples,
      containerStartedAt: new Date(startedAtMs).toISOString(),
      readySampleSettledAt: new Date(readySampleSettledAtMs).toISOString(),
    };
    try {
      await this.tracker.withCancellation(
        observation.applicationId,
        async (signal) => {
          const { stdout } = await this.guest.runWithOutput(
            observation.containerId,
            androidBootEventCommand(startedAtMs),
            { deadline: new OperationDeadline(bootEventTimeoutMs), signal },
          );
          signal.throwIfAborted();
          const events = parseAndroidBootEvents(
            stdout,
            startedAtMs,
            readySampleSettledAtMs,
          );
          this.logger.log({
            ...details,
            outcome: events.length ? 'collected' : 'empty',
            events,
          });
        },
      );
    } catch {
      this.logger.log({ ...details, outcome: 'unavailable' });
    }
  }

  private isRetryableBootObservation(error: unknown): boolean {
    return (
      error instanceof OperationDeadlineExceededError ||
      this.runtimeErrors.isTransientTransportError(error)
    );
  }

  shouldPrepareRemoteAccess(app: AndroidApplication) {
    return isRedroidRuntime(app.containerImage, app.runtimeKind);
  }

  /** Admitted after guarded runtime start; callers must join this work before teardown. */
  async prepareNetworkAttachment(
    app: AndroidApplication,
    reservationId: string,
  ): Promise<PreparedNetworkAttachment | undefined> {
    return this.tracker.withCancellation(app.id, async (signal) => {
      this.assertContainerId(app);
      this.tracker.ensureActive(app.id);
      const { containerId, networkName } = app;
      const deadline = new OperationDeadline(
        this.config.getOrThrow<number>('app.redroid.adbTimeoutSeconds') * 1000,
      );
      const timings = this.remoteAccessTimings();
      let outcome = 'failed';
      try {
        const attachment = await this.attachSidecar(
          networkName,
          deadline,
          timings,
          signal,
        );
        this.tracker.ensureActive(app.id);
        deadline.throwIfExpired();
        outcome = attachment.connected ? 'connected' : 'unavailable';
        return {
          reservationId,
          containerId,
          networkName,
          attachment,
          expiresAt: performance.now() + adbSetupObservationTtlMs,
        };
      } catch (error) {
        this.tracker.ensureActive(app.id);
        if (
          error instanceof OperationDeadlineExceededError ||
          this.runtimeErrors.isTransientTransportError(error)
        ) {
          outcome = 'retry_after_boot';
          return undefined;
        }
        throw error;
      } finally {
        await this.logs.append(app.id, 'Android network attachment completed', {
          reservationId,
          containerId,
          networkName,
          outcome,
          networkAttachmentMs: timings.networkAttachmentMs,
          ...timings.networkAttachment,
        });
      }
    });
  }

  async prepareRemoteAccess(
    app: AndroidApplication,
    reservationId?: string,
    preparedNetwork?: PreparedNetworkAttachment,
    readinessStartedAt = performance.now(),
  ) {
    return this.tracker.withCancellation(app.id, async (signal) => {
      this.assertContainerId(app);
      const timeoutMs =
        this.config.getOrThrow<number>('app.redroid.adbTimeoutSeconds') * 1000;
      const startedAt = performance.now();
      const attachmentWaitAfterBootMs = Math.max(
        0,
        startedAt - readinessStartedAt,
      );
      const deadline = new OperationDeadline(
        Math.max(0, timeoutMs - attachmentWaitAfterBootMs),
      );
      const timings = this.remoteAccessTimings();
      try {
        const tcpAdb = await this.tcpAdb
          .prepare(app, deadline, signal)
          .finally(() => {
            timings.propertySetupMs = Math.round(performance.now() - startedAt);
          });
        if (tcpAdb.stdout.includes(adbGuestGuardPartial)) {
          // Diagnostics only: the device is protected, so a failed write must not fail the start.
          await this.logs
            .append(app.id, adbGuestGuardPartialLog, { adbPort: app.adbPort })
            .catch(() => undefined);
        }
        deadline.throwIfExpired();
        const initialAttachment =
          preparedNetwork &&
          preparedNetwork.reservationId === reservationId &&
          preparedNetwork.containerId === app.containerId &&
          preparedNetwork.networkName === app.networkName &&
          preparedNetwork.expiresAt > performance.now() &&
          preparedNetwork.attachment.sidecarGeneration ===
            this.sidecar.adbTargetGeneration
            ? preparedNetwork.attachment
            : undefined;
        await this.waitForRedroidAdbFromSidecar(
          app,
          deadline,
          timings,
          initialAttachment,
          signal,
        );
        this.tracker.ensureActive(app.id);
        await this.logs.append(app.id, 'Prepared Android remote access', {
          adbPort: app.adbPort,
          reservationId,
          ...timings,
          attachmentWaitAfterBootMs: Math.round(attachmentWaitAfterBootMs),
          elapsedMs: Math.round(performance.now() - startedAt),
        });
      } catch (error) {
        this.logger.debug({
          message: 'Android remote access preparation failed.',
          applicationId: app.id,
          reservationId,
          ...timings,
          attachmentWaitAfterBootMs: Math.round(attachmentWaitAfterBootMs),
          elapsedMs: Math.round(performance.now() - startedAt),
        });
        if (error instanceof OperationDeadlineExceededError) {
          throw new Error(
            `Timed out preparing Android remote access after ${timeoutMs / 1000}s.`,
            { cause: error },
          );
        }
        throw error;
      }
    });
  }

  private async waitForRedroidAdbFromSidecar(
    app: AndroidApplication,
    deadline: OperationDeadline,
    timings: RemoteAccessTimings,
    initialAttachment?: SidecarAttachment,
    signal?: AbortSignal,
  ) {
    this.assertContainerId(app);

    // Activation can launch an attached APK before anyone opens a viewer.
    const purpose = app.apkFilePath ? 'interactive' : 'transport';
    const pause = () =>
      pauseWithinDeadline(deadline, adbPollIntervalMs, signal);
    let lastProbe = 'ADB sidecar readiness was not reported.';
    let setup: AdbSetup | undefined;

    while (deadline.remainingMs() > 0) {
      this.tracker.ensureActive(app.id);
      const recentSetup =
        setup &&
        setup.generation === this.sidecar.adbTargetGeneration &&
        setup.expiresAt > performance.now()
          ? setup
          : undefined;
      const reused = {
        attachment: recentSetup?.attachment ?? initialAttachment,
        observation: recentSetup?.observation,
      };
      initialAttachment = undefined;
      let observed;
      try {
        observed = await this.observeAdbSetup(
          app,
          deadline,
          timings,
          reused,
          signal,
        );
      } catch (error) {
        setup = undefined;
        if (!this.runtimeErrors.isTransientTransportError(error)) {
          throw error;
        }

        lastProbe = getErrorMessage(error);
        this.logger.warn(
          `Redroid ADB sidecar readiness for ${app.id} hit a transient Docker transport error: ${lastProbe}`,
        );
        await pause();
        continue;
      }
      deadline.throwIfExpired();
      const { runtimeState, sidecarTarget, observation } = observed;

      if (!runtimeState.exists || !runtimeState.running) {
        throw this.androidBootExitedError(runtimeState);
      }

      if (!sidecarTarget.configured || !sidecarTarget.connected) {
        setup = undefined;
        lastProbe =
          sidecarTarget.message ??
          sidecarTarget.error?.message ??
          'Display sidecar is not attached to the app network.';
        await pause();
        continue;
      }

      const generation = sidecarTarget.sidecarGeneration;
      if (generation !== this.sidecar.adbTargetGeneration) {
        setup = undefined;
        await pause();
        continue;
      }
      setup = recentSetup ?? {
        generation,
        observation,
        attachment: sidecarTarget,
        expiresAt: performance.now() + adbSetupObservationTtlMs,
      };
      const { adbHost } = observation;
      const adbTarget = await this.probeSidecarAdb(
        app,
        { adbHost, purpose },
        deadline,
        timings,
        signal,
      );
      lastProbe =
        adbTarget.message ??
        adbTarget.error?.message ??
        `No ADB response from ${adbHost}:${app.adbPort}.`;

      if (
        generation !== this.sidecar.adbTargetGeneration ||
        !adbTarget.configured
      ) {
        setup = undefined;
      } else if (adbTarget.connected) {
        this.viewerNetwork.rememberProvisionedAdb(app, {
          ...observation,
          sidecarGeneration: generation,
          target: adbTarget,
          purpose,
        });
        return;
      }

      if (adbTarget.error?.code === 'adb_missing') {
        throw new Error(lastProbe);
      }
      await pause();
    }

    throw new Error(
      `Timed out waiting for redroid ADB from display sidecar after ${deadline.timeoutMs / 1000}s. Last probe: ${lastProbe}`,
    );
  }

  /** Observes the runtime, sidecar attachment and ADB target together. */
  private async observeAdbSetup(
    app: AndroidApplication & { containerId: string },
    deadline: OperationDeadline,
    timings: RemoteAccessTimings,
    reused: {
      attachment?: SidecarAttachment;
      observation?: ProvisioningAdbObservation;
    },
    signal?: AbortSignal,
  ) {
    const [runtime, attachment, target] = await Promise.allSettled([
      this.runtimes.observe(deviceRuntimeRef(app, app.containerId), {
        deadline,
        signal,
      }),
      reused.attachment ??
        this.attachSidecar(app.networkName, deadline, timings, signal),
      reused.observation ??
        this.viewerNetwork.observeProvisioningAdbTarget(app, {
          deadline,
          signal,
        }),
    ]);
    this.tracker.ensureActive(app.id);
    if (runtime.status === 'rejected') throw runtime.reason;
    if (attachment.status === 'rejected') throw attachment.reason;
    if (target.status === 'rejected') throw target.reason;
    return {
      runtimeState: runtime.value,
      sidecarTarget: attachment.value,
      observation: target.value,
    };
  }

  /** Connects the sidecar to the guest's ADB and records the attempt. */
  private async probeSidecarAdb(
    app: AndroidApplication,
    { adbHost, purpose }: { adbHost: string; purpose: AdbPurpose },
    deadline: OperationDeadline,
    timings: RemoteAccessTimings,
    signal?: AbortSignal,
  ) {
    const startedAt = performance.now();
    timings.adbProbeAttempts += 1;
    const adbTarget = await this.adbTargets
      .connectAdb(adbHost, app.adbPort, deadline, signal, purpose)
      .finally(() => {
        timings.adbProbeMs += Math.round(performance.now() - startedAt);
      });
    this.tracker.ensureActive(app.id);
    deadline.throwIfExpired();

    await this.logs.append(app.id, 'Redroid ADB sidecar probe', {
      networkName: app.networkName,
      adbHost,
      adbPort: app.adbPort,
      purpose,
      configured: adbTarget.configured,
      connected: adbTarget.connected,
      message: adbTarget.message,
      error: adbTarget.error?.message ?? null,
    });
    this.tracker.ensureActive(app.id);
    deadline.throwIfExpired();
    return adbTarget;
  }

  private remoteAccessTimings(): RemoteAccessTimings {
    return {
      propertySetupMs: 0,
      networkAttachmentMs: 0,
      networkAttachment: {
        sidecarQueueMs: 0,
        sidecarPreparationMs: 0,
        networkInspectMs: 0,
        dockerMutationQueueMs: 0,
        networkConnectMs: 0,
        networkConvergenceMs: 0,
      },
      adbProbeMs: 0,
      adbProbeAttempts: 0,
    };
  }

  private async attachSidecar(
    networkName: string,
    deadline: OperationDeadline,
    timings: RemoteAccessTimings,
    signal?: AbortSignal,
  ) {
    const startedAt = performance.now();
    try {
      return await this.sidecar.ensureSidecarOnNetwork(
        networkName,
        deadline,
        timings.networkAttachment,
        signal,
      );
    } finally {
      timings.networkAttachmentMs += Math.round(performance.now() - startedAt);
    }
  }

  private assertContainerId(
    app: AndroidApplication,
  ): asserts app is AndroidApplication & {
    containerId: string;
  } {
    if (!app.containerId) {
      throw new InternalServerErrorException('Container is required.');
    }
  }

  private androidBootExitedError(runtimeState: DeviceRuntimeState) {
    return new ApplicationFailureError(
      runtimeExitFailureCode(runtimeState, true),
      this.androidBootExitedMessage(runtimeState),
      runtimeState.exitCode ?? null,
    );
  }

  private androidBootExitedMessage(runtimeState: DeviceRuntimeState) {
    if (!runtimeState.exists) {
      return 'Managed container no longer exists before Android finished booting.';
    }

    const exitCode =
      runtimeState.exitCode === null || runtimeState.exitCode === undefined
        ? ''
        : ` with exit code ${runtimeState.exitCode}`;
    const dockerError = runtimeState.error
      ? ` Docker reported: ${runtimeState.error}`
      : '';
    const oomKilled = runtimeState.oomKilled
      ? ' Docker reported that the container was OOM-killed.'
      : '';

    return `Managed container ${runtimeState.status ?? 'exited'}${exitCode} before Android finished booting.${oomKilled}${dockerError}`;
  }

  private async collectBootDiagnostics(
    app: AndroidApplication,
    signal: AbortSignal,
  ) {
    const deadline = new OperationDeadline(bootDiagnosticTimeoutMs);
    signal.throwIfAborted();
    this.assertContainerId(app);
    const command = [
      'sh',
      '-lc',
      [
        'echo "== props =="',
        'for prop in dev.bootcomplete service.bootanim.exit init.svc.bootanim init.svc.zygote init.svc.zygote64 init.svc.surfaceflinger init.svc.servicemanager init.svc.hwservicemanager init.svc.adbd ro.hardware ro.boot.use_memfd sys.use_memfd; do printf "%s=" "$prop"; getprop "$prop" 2>/dev/null || true; done',
        'echo "== binder devices =="',
        'ls -la /dev/binder /dev/hwbinder /dev/vndbinder /dev/ashmem /dev/binderfs 2>&1 || true',
        'echo "== binder proc =="',
        'cat /proc/filesystems /proc/misc 2>/dev/null | grep -E "binder|ashmem" || true',
        'echo "== mounts =="',
        'mount | grep -E "binder|ashmem|/data" || true',
        'echo "== processes =="',
        'ps -A 2>/dev/null | head -80 || ps 2>/dev/null | head -80 || true',
        'echo "== data =="',
        'df -h /data 2>&1 || true',
        'ls -la /data 2>&1 | head -40 || true',
      ].join('; '),
    ];

    let probe: string;
    try {
      const { stdout, stderr } = await this.guest.runWithOutput(
        app.containerId,
        command,
        { deadline, signal },
      );
      probe = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
    } catch (error) {
      probe = getErrorMessage(error);
    }

    this.tracker.ensureActive(app.id);
    signal.throwIfAborted();
    let containerLogs: string;
    try {
      deadline.throwIfExpired();
      containerLogs = await this.lifecycle.getBoundedContainerLogs(
        app.containerId,
        200,
        256 * 1024,
        { deadline, signal },
      );
    } catch (error) {
      containerLogs = getErrorMessage(error);
    }

    const combined = `${probe}\n${containerLogs}`.toLowerCase();
    const summary = androidBootDiagnosticSummary(combined);

    return {
      summary,
      probe: truncateDiagnosticText(probe, 12_000),
      containerLogs: truncateDiagnosticText(containerLogs, 12_000),
    };
  }
}
