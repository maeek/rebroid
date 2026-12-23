import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  parseCommandLine,
  isManagedRedroidGpuArg,
  redroidGpuModeArgKey,
  redroidGpuNodeArgKey,
  type AndroidRenderingSettings,
} from '@rebroid/core/android/redroid-runtime';
import { getErrorMessage } from '../../../common/error-message';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import {
  DOCKER_CONTAINER_LIFECYCLE,
  type DockerContainerLifecyclePort,
} from '../../../docker/contracts/docker-container-lifecycle.port';
import {
  DOCKER_CONTAINER_PROVISIONING,
  type DockerContainerProvisioningPort,
} from '../../../docker/contracts/docker-container-provisioning.port';
import {
  dockerDeviceMappingKey,
  parseDockerDeviceMapping,
  type DockerDeviceMapping,
} from '../../../docker/contracts/docker-device-mapping';
import {
  isReducedProfile,
  loopDeviceDrift,
  redroidContainerProfileOf,
  runtimeDeviceMappingsMatch,
} from '../../../docker/contracts/docker-container-profile';
import { NetworkPolicyService } from '../../../network-policy/services/network-policy.service';
import { SettingsService } from '../../../settings/settings.service';
import type { RedroidContainerProfile } from '../../../config/redroid-container-profile';
import type { AndroidApplication } from '../../android-application.entity';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';

interface RuntimeConfiguration {
  containerArgs: string | string[] | null;
  devices: string[];
  optionalDevices: string[];
  rendering: AndroidRenderingSettings | null;
  security: { profile: RedroidContainerProfile; cgroupnsMode: string };
}

@Injectable()
export class AndroidAppsRuntimeConfigurationService {
  constructor(
    private readonly config: RedroidRuntimeConfigService,
    private readonly settings: SettingsService,
    @Inject(DOCKER_CONTAINER_LIFECYCLE)
    private readonly lifecycle: DockerContainerLifecyclePort,
    private readonly networkPolicy: NetworkPolicyService,
    @Inject(DOCKER_CONTAINER_PROVISIONING)
    private readonly containers: DockerContainerProvisioningPort,
  ) {}

  /** The saved profile, unless the deployment still uses the legacy `REDROID_PRIVILEGED=false`. */
  async resolveSecurity(): Promise<RuntimeConfiguration['security']> {
    const saved = await this.settings.readAndroidContainerSecurity();
    return {
      profile:
        this.config.containerProfile === 'unprivileged'
          ? 'unprivileged'
          : saved.profile,
      cgroupnsMode: saved.cgroupnsMode,
    };
  }

  async resolve(app: AndroidApplication): Promise<RuntimeConfiguration> {
    const devices = [...this.config.devices];
    const optionalDevices = [...this.config.optionalDevices];
    const security = await this.resolveSecurity();
    if (app.runtimeKind !== 'redroid') {
      return {
        containerArgs: app.containerArgs,
        devices,
        optionalDevices,
        rendering: null,
        security,
      };
    }

    const saved = await this.settings.readAndroidRendering();
    const renderDevice = saved.mode === 'host' ? saved.renderDevice : null;
    const originalArgs = parseCommandLine(app.containerArgs) ?? [];
    const renderingIndex = originalArgs.findIndex(isManagedRedroidGpuArg);
    const containerArgs = originalArgs.filter(
      (arg) => !isManagedRedroidGpuArg(arg),
    );
    const renderingArgs = [
      `${redroidGpuModeArgKey}=${renderDevice ? 'host' : 'guest'}`,
    ];
    if (renderDevice) {
      const requiredMapping = `${renderDevice}:${renderDevice}:rwm`;
      this.removeDuplicateMapping(devices, renderDevice, requiredMapping);
      this.removeDuplicateMapping(
        optionalDevices,
        renderDevice,
        requiredMapping,
      );
      devices.push(requiredMapping);
      renderingArgs.push(`${redroidGpuNodeArgKey}=${renderDevice}`);
    }
    containerArgs.splice(
      renderingIndex < 0 ? 0 : renderingIndex,
      0,
      ...renderingArgs,
    );
    return {
      containerArgs,
      devices,
      optionalDevices,
      rendering: { mode: saved.mode, renderDevice },
      security,
    };
  }

  async removeIfConfigurationChanged(
    app: AndroidApplication,
    configuration: RuntimeConfiguration,
  ) {
    const containerId = app.containerId;
    if (!containerId || !configuration.rendering) return false;
    const inspect = await this.lifecycle.inspectContainer(containerId);
    const desiredArgs = Array.isArray(configuration.containerArgs)
      ? configuration.containerArgs.filter(isManagedRedroidGpuArg)
      : [];
    const currentArgs = (inspect.Config.Cmd ?? []).filter(
      isManagedRedroidGpuArg,
    );
    const cgroupnsMode = (inspect.HostConfig as { CgroupnsMode?: string })
      .CgroupnsMode;
    const expectedCgroupnsMode = configuration.security.cgroupnsMode;
    if (
      currentArgs.length === desiredArgs.length &&
      desiredArgs.every((argument) => currentArgs.includes(argument)) &&
      (!expectedCgroupnsMode || cgroupnsMode === expectedCgroupnsMode) &&
      runtimeDeviceMappingsMatch(
        (inspect.HostConfig.Devices ?? []) as DockerDeviceMapping[],
        {
          devices: configuration.devices,
          optionalDevices: configuration.optionalDevices,
          profile: configuration.security.profile,
        },
      ) &&
      redroidContainerProfileOf(inspect) === configuration.security.profile &&
      !(await this.hasOutdatedLoopDevices(
        app,
        (inspect.HostConfig.Devices ?? []) as DockerDeviceMapping[],
        configuration.security.profile,
      ))
    )
      return false;

    if (inspect.State.Running) {
      throw new ConflictException(
        'Stop the application before applying the new runtime configuration.',
      );
    }
    await this.lifecycle.removeContainer(containerId, {
      applicationId: app.id,
      force: false,
      removeVolumes: false,
    });
    await this.networkPolicy.remove(app, containerId);
    return true;
  }

  /**
   * Whether a stopped container has to be replaced for the host's loop devices. A temporary profile
   * lives in the container, so it is given up only when the engine could not start it anyway.
   */
  private async hasOutdatedLoopDevices(
    app: AndroidApplication,
    mapped: DockerDeviceMapping[],
    profile: RedroidContainerProfile,
  ) {
    if (!isReducedProfile(profile)) return false;
    const drift = loopDeviceDrift(
      profile,
      mapped,
      await this.containers.hostLoopDevices(),
    );
    return (
      drift === 'missing' ||
      (drift === 'unmapped' &&
        app.profileMode === ApplicationProfileMode.Persistent)
    );
  }

  explainDeviceError(error: unknown, renderDevice: string | null | undefined) {
    if (renderDevice && getErrorMessage(error).includes(renderDevice)) {
      return new Error(
        `Docker could not map GPU render device ${renderDevice}. Check the device on the Docker host or select Software in Android GPU rendering settings.`,
        { cause: error },
      );
    }
    return error;
  }

  private removeDuplicateMapping(
    devices: string[],
    renderDevice: string,
    requiredMapping: string,
  ) {
    for (let index = devices.length - 1; index >= 0; index -= 1) {
      const device = parseDockerDeviceMapping(devices[index]);
      if (device?.PathInContainer !== renderDevice) continue;
      if (dockerDeviceMappingKey(device) !== requiredMapping) {
        throw new ConflictException(
          `The GPU render device ${renderDevice} conflicts with a deployment device mapping. Correct the mapping or select Software.`,
        );
      }
      devices.splice(index, 1);
    }
  }
}
