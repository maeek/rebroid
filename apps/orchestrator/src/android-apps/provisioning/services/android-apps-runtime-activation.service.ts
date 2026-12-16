import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../../common/error-message';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import {
  DEVICE_RUNTIME_LIFECYCLE,
  type DeviceRuntimeLifecyclePort,
} from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import {
  DOCKER_CONTAINER_PROVISIONING,
  type DockerContainerProvisioningPort,
} from '../../../docker/contracts/docker-container-provisioning.port';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../../docker/contracts/docker-image-runtime.port';
import {
  DOCKER_RESOURCE_RUNTIME,
  type DockerResourceRuntimePort,
} from '../../../docker/contracts/docker-resource-runtime.port';
import { AndroidApplication } from '../../android-application.entity';
import {
  AndroidAppsLifecycleTransitionService,
  AndroidAppReservationLostError,
} from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsProvisioningTrackerService } from '../../common/services/android-apps-provisioning-tracker.service';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import { AndroidApplicationLifecycleStage } from '../../contracts/android-application-status';
import {
  AndroidAppLifecycleJobKind,
  type AndroidAppLifecycleReservation,
} from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsRuntimeNetworkService } from '../../network/services/android-apps-runtime-network.service';
import { AndroidAppsProvisioningAndroidService } from './android-apps-provisioning-android.service';
import { AndroidAppsRuntimeConfigurationService } from './android-apps-runtime-configuration.service';

import { AndroidKeyboardLayoutService } from './android-keyboard-layout.service';
import {
  DEVICE_RUNTIME_OBSERVATION,
  type DeviceRuntimeObservationPort,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import { deviceRuntimeRef } from '../../common/utils/device-runtime-ref';

type ActivationSource = 'provision' | 'start';
type RuntimeConfiguration = Awaited<
  ReturnType<AndroidAppsRuntimeConfigurationService['resolve']>
>;

@Injectable()
export class AndroidAppsRuntimeActivationService {
  private readonly logger = new Logger(
    AndroidAppsRuntimeActivationService.name,
  );

  constructor(
    private readonly redroidConfig: RedroidRuntimeConfigService,
    @Inject(DEVICE_RUNTIME_LIFECYCLE)
    private readonly lifecycle: DeviceRuntimeLifecyclePort,
    @Inject(DOCKER_CONTAINER_PROVISIONING)
    private readonly containers: DockerContainerProvisioningPort,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly resources: DockerResourceRuntimePort,
    private readonly android: AndroidAppsProvisioningAndroidService,
    private readonly network: AndroidAppsRuntimeNetworkService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
    private readonly tracker: AndroidAppsProvisioningTrackerService,
    private readonly logs: AndroidAppsLogService,
    private readonly configurations: AndroidAppsRuntimeConfigurationService,
    private readonly keyboardLayout: AndroidKeyboardLayoutService,
    @Inject(DEVICE_RUNTIME_OBSERVATION)
    private readonly runtimes: DeviceRuntimeObservationPort,
  ) {}

  async activate(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
    source: ActivationSource,
  ) {
    const configuration = await this.configurations.resolve(app);
    this.logEngineSummary(app.id);
    await this.ensureImageAvailable(app, reservation);
    try {
      await this.activateContainer(app, reservation, source, configuration);
    } catch (error) {
      if (error instanceof AndroidAppReservationLostError) throw error;
      this.tracker.ensureActive(app.id);
      const containerId = app.containerId;
      if (
        !containerId ||
        (await this.runtimes.observe(deviceRuntimeRef(app, containerId))).exists
      ) {
        throw error;
      }

      const updated = await this.transitions.updateProgress(reservation, {
        containerId: null,
        appliedRendering: null,
        statusMessage:
          'The runtime container disappeared. Creating a replacement.',
      });
      if (!updated) throw error;

      app.containerId = null;
      app.appliedRendering = null;
      await this.logs.append(
        app.id,
        'Retrying after runtime container disappeared',
        {
          containerId,
        },
      );
      await this.activateContainer(app, reservation, source, configuration);
    }
  }

  private async activateContainer(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
    source: ActivationSource,
    configuration: RuntimeConfiguration,
  ) {
    this.tracker.ensureActive(app.id);
    await this.prepareContainer(app, reservation, source, configuration);
    await this.startContainer(app, reservation).catch((error: unknown) => {
      throw this.configurations.explainDeviceError(
        error,
        configuration.rendering?.renderDevice,
      );
    });
    try {
      await this.prepareAndroid(app, reservation);
    } catch (error) {
      await this.stopAfterAndroidFailure(app, error);
      throw error;
    }
  }

  private logEngineSummary(applicationId: string) {
    void this.resources
      .engineSummary()
      .then((summary) =>
        this.logs.append(applicationId, 'Container engine selected', summary),
      )
      .catch((error) => {
        this.logger.warn(
          `Could not collect container engine summary for ${applicationId}: ${getErrorMessage(error)}`,
        );
      });
  }

  /** Android that never became ready, or never got its ADB guard, must not keep running. */
  private async stopAfterAndroidFailure(
    app: AndroidApplication,
    error: unknown,
  ) {
    // A lost reservation or a cancellation hands the runtime to the operation that took over.
    if (
      error instanceof AndroidAppReservationLostError ||
      this.tracker.isCancelled(app.id) ||
      !app.containerId
    ) {
      return;
    }
    const containerId = app.containerId;
    try {
      await this.logs.append(
        app.id,
        'Stopping runtime after Android preparation failed',
        { containerId, message: getErrorMessage(error) },
      );
    } catch {
      // Diagnostics must not keep the runtime running.
    }
    try {
      await this.lifecycle.stopContainer(containerId, 10);
    } catch (stopError) {
      this.logger.error(
        `Could not stop ${app.id} after Android preparation failed: ${getErrorMessage(stopError)}`,
      );
    }
  }

  private async ensureImageAvailable(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
  ) {
    if (await this.images.imageExists(app.containerImage)) {
      return;
    }

    this.tracker.ensureActive(app.id);
    await this.transitions.advanceJob(reservation, {
      lifecycleStage: AndroidApplicationLifecycleStage.ImagePulling,
      statusMessage: `Docker image "${app.containerImage}" is not available locally. Pulling it now.`,
    });
    await this.tracker.waitForImage(app.id, (signal) =>
      this.images.pullImage(app.containerImage, (message) => {
        if (signal.aborted) return;
        const statusMessage = message || `Pulling ${app.containerImage}.`;
        void this.transitions
          .updateProgress(reservation, { statusMessage })
          .catch((error) => {
            this.logger.warn(
              `Could not persist image pull progress for ${app.id}: ${getErrorMessage(error)}`,
            );
          });
        void this.logs
          .append(app.id, 'Image pull progress', {
            image: app.containerImage,
            message: statusMessage,
          })
          .catch((error) => {
            this.logger.warn(
              `Could not write image pull log for ${app.id}: ${getErrorMessage(error)}`,
            );
          });
      }),
    );
    this.tracker.ensureActive(app.id);
  }

  private async prepareContainer(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
    source: ActivationSource,
    configuration: RuntimeConfiguration,
  ) {
    await this.discardOutdatedContainer(app, reservation, configuration);
    if (app.containerId) {
      await this.transitions.advanceJob(reservation, {
        lifecycleStage: AndroidApplicationLifecycleStage.ContainerStarting,
        statusMessage: 'Starting application container.',
      });
      await this.network.attachRuntimeSupport(app);
      return;
    }

    await this.transitions.advanceJob(reservation, {
      lifecycleStage: AndroidApplicationLifecycleStage.VolumeCreating,
      statusMessage: 'Preparing application storage and network boundary.',
    });
    await this.network.createRuntimeBoundary(app);
    // Recomputed for every new container: a re-created network has a new subnet.
    app.networkIp = await this.network.deviceFixedIp(app);
    this.tracker.ensureActive(app.id);
    await this.transitions.advanceJob(reservation, {
      lifecycleStage: AndroidApplicationLifecycleStage.ContainerCreating,
      statusMessage: `Creating application container ${app.containerName}.`,
    });

    const container = await this.createContainer(app, configuration);
    await this.recordCreatedContainer(
      app,
      reservation,
      source,
      container.id,
      configuration,
    );
  }

  /** Removes a stopped container whose runtime configuration changed. */
  private async discardOutdatedContainer(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
    configuration: RuntimeConfiguration,
  ) {
    if (
      !(await this.configurations.removeIfConfigurationChanged(
        app,
        configuration,
      ))
    )
      return;
    app.containerId = null;
    app.appliedRendering = null;
    await this.transitions.advanceJob(reservation, {
      containerId: null,
      appliedRendering: null,
      statusMessage:
        'Runtime configuration changed. Creating a replacement container.',
    });

    this.tracker.ensureActive(app.id);
  }

  private async createContainer(
    app: AndroidApplication,
    configuration: RuntimeConfiguration,
  ) {
    const disableIpv6 = Boolean(app.egressGatewayId);
    try {
      return await this.createContainerWith(app, configuration, disableIpv6);
    } catch (error) {
      // A kernel booted without IPv6 rejects the sysctl; it has no IPv6 to turn off.
      if (!disableIpv6 || !getErrorMessage(error).includes('disable_ipv6'))
        throw error;
      this.logger.warn(
        `Creating ${app.id} with IPv6 settings left alone: ${getErrorMessage(error)}`,
      );
      return this.createContainerWith(app, configuration, false);
    }
  }

  private createContainerWith(
    app: AndroidApplication,
    configuration: RuntimeConfiguration,
    disableIpv6: boolean,
  ) {
    return this.containers
      .createApplicationContainer({
        applicationId: app.id,
        containerName: app.containerName,
        networkName: app.networkName,
        volumeName: app.volumeName,
        image: app.containerImage,
        dataMountPath: this.redroidConfig.dataMountPath,
        adbPort: app.adbPort,
        securityProfile: this.redroidConfig.containerProfile,
        persistentData: app.profileMode === ApplicationProfileMode.Persistent,
        memoryLimitMb: app.memoryLimitMb,
        cpuLimitCpus: app.cpuLimitCpus,
        containerArgs: configuration.containerArgs,
        securityOptions: this.redroidConfig.securityOptions,
        cgroupnsMode: this.redroidConfig.cgroupnsMode,
        devices: configuration.devices,
        optionalDevices: configuration.optionalDevices,
        requireMatchingConfiguration: configuration.rendering !== null,
        networkIpv4: app.networkIp,
        disableIpv6,
      })
      .catch((error: unknown) => {
        throw this.configurations.explainDeviceError(
          error,
          configuration.rendering?.renderDevice,
        );
      });
  }

  /** Publishes the new container id under the reservation before anything else. */
  private async recordCreatedContainer(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
    source: ActivationSource,
    containerId: string,
    configuration: RuntimeConfiguration,
  ) {
    app.containerId = containerId;
    app.appliedRendering = configuration.rendering
      ? { containerId, ...configuration.rendering }
      : null;
    app.recreateContainerOnNextStart = false;
    await this.transitions.advanceJob(
      reservation,
      {
        containerId,
        networkIp: app.networkIp,
        appliedRendering: app.appliedRendering,
      },
      {
        containerImage: app.containerImage,
        runtimeKind: app.runtimeKind,
        containerArgs: app.containerArgs,
        memoryLimitMb: app.memoryLimitMb,
        cpuLimitCpus: app.cpuLimitCpus,
      },
    );

    await this.logs.append(
      app.id,
      source === 'provision'
        ? 'Container created'
        : 'Container created for start',
      {
        containerId,
        containerName: app.containerName,
        image: app.containerImage,
      },
    );
  }

  private async startContainer(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
  ) {
    this.tracker.ensureActive(app.id);
    if (!app.containerId) {
      throw new Error('Runtime container was not created.');
    }
    await this.transitions.advanceJob(reservation, {
      lifecycleStage: AndroidApplicationLifecycleStage.ContainerStarting,
      statusMessage: 'Starting application container.',
    });
    const containerId = app.containerId;
    if (this.android.shouldPrepareRemoteAccess(app)) {
      await this.keyboardLayout.prepare(containerId);
      this.tracker.ensureActive(app.id);
    }
    await this.network.startWithPolicy(
      app,
      () => {
        this.tracker.ensureActive(app.id);
        return this.lifecycle.startContainer(containerId);
      },
      {
        log: reservation.kind === AndroidAppLifecycleJobKind.Provision,
        recordLastStartedAt: true,
        retryAttempts: 10,
      },
    );
    // The container is running now, so a diagnostics failure must not abandon it before Android
    // preparation, which stops it on failure.
    try {
      await this.logs.append(app.id, 'Container start requested', {
        containerId: app.containerId,
      });
    } catch (error) {
      this.logger.warn(
        `Could not record the container start for ${app.id}: ${getErrorMessage(error)}`,
      );
    }
    this.tracker.ensureActive(app.id);
  }

  private async prepareAndroid(
    app: AndroidApplication,
    reservation: AndroidAppLifecycleReservation,
  ) {
    if (!this.android.shouldPrepareRemoteAccess(app)) {
      await this.logs.append(app.id, 'Runtime readiness skipped', {
        image: app.containerImage,
        reason: 'Image is not identified as a Redroid runtime.',
      });
      return;
    }

    await this.transitions.advanceJob(reservation, {
      lifecycleStage: AndroidApplicationLifecycleStage.AndroidBooting,
      statusMessage: 'Waiting for Android to finish booting.',
    });

    this.tracker.ensureActive(app.id);
    await this.android.prepareRuntime(app, reservation.id, async () => {
      await this.transitions.advanceJob(reservation, {
        lifecycleStage: AndroidApplicationLifecycleStage.AndroidBooting,
        statusMessage: 'Preparing Android remote access.',
      });

      this.tracker.ensureActive(app.id);
    });
  }
}
