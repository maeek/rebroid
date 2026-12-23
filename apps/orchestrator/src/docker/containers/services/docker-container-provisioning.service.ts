import { Injectable } from '@nestjs/common';
import { readdir, readFile } from 'node:fs/promises';
import { release } from 'node:os';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { ApplicationContainerSpec } from '../../docker.types';
import { parseCommandLine } from '@rebroid/core/android/redroid-runtime';
import { DockerImageRuntimeService } from '../../images/services/docker-image-runtime.service';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { withHostTimezoneEnv } from '../../utils/docker-container-env.utils';
import type { DockerContainerProvisioningPort } from '../../contracts/docker-container-provisioning.port';

import {
  parseDockerDeviceMappings,
  type DockerDeviceMapping,
} from '../../contracts/docker-device-mapping';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  binderMajorOf,
  isReducedProfile,
  loopDevicesOf,
  redroidContainerProfileHostConfig,
  redroidContainerProfileLabel,
  redroidContainerProfileOf,
  redroidContainerProfileOptionalDevices,
  runtimeDeviceMappingsMatch,
} from '../../contracts/docker-container-profile';

@Injectable()
export class DockerContainerProvisioningService implements DockerContainerProvisioningPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly images: DockerImageRuntimeService,
    private readonly lifecycle: DockerContainerLifecycleService,
  ) {}

  async createApplicationContainer(spec: ApplicationContainerSpec) {
    await this.images.ensureImage(spec.image);

    const existing = await this.lifecycle.findContainerByName(
      spec.containerName,
      spec.applicationId,
    );
    if (existing) {
      return this.reuseExistingContainer(existing.Id, spec);
    }

    const profile = redroidContainerProfileHostConfig(
      spec.securityProfile,
      spec.securityProfile === 'hardened'
        ? { binderMajor: await this.hostBinderMajor() }
        : undefined,
    );
    const hostConfig: import('dockerode').HostConfig = {
      ...profile.hostConfig,
      NetworkMode: spec.networkName,
      PublishAllPorts: false,
      AutoRemove: false,
      RestartPolicy: {
        Name: 'no',
      },
    };

    if (spec.persistentData) {
      hostConfig.Mounts = [
        ...(profile.hostConfig.Mounts ?? []),
        {
          Type: 'volume',
          Source: spec.volumeName,
          Target: spec.dataMountPath,
        },
      ];
    }

    if (spec.memoryLimitMb) {
      hostConfig.Memory = spec.memoryLimitMb * 1024 * 1024;
    }

    if (spec.cpuLimitCpus) {
      const cpuPeriod = 100_000;

      hostConfig.CpuPeriod = cpuPeriod;
      hostConfig.CpuQuota = Math.max(
        1,
        Math.trunc(spec.cpuLimitCpus * cpuPeriod),
      );
      hostConfig.CpuShares = Math.max(2, Math.trunc(spec.cpuLimitCpus * 1024));
    }

    if (spec.disableIpv6) {
      hostConfig.Sysctls = {
        'net.ipv6.conf.all.disable_ipv6': '1',
        'net.ipv6.conf.default.disable_ipv6': '1',
      };
    }

    const securityOptions = [
      ...new Set([...profile.securityOptions, ...(spec.securityOptions ?? [])]),
    ];
    if (securityOptions.length) {
      hostConfig.SecurityOpt = securityOptions;
    }

    const requiredDevices = parseDockerDeviceMappings(spec.devices);
    const hostLoopDevices = isReducedProfile(spec.securityProfile)
      ? await this.hostLoopDevices()
      : null;
    let optionalDevices = this.optionalDevicesOf(spec, hostLoopDevices ?? []);
    this.applyDevices(hostConfig, requiredDevices, optionalDevices);

    if (spec.cgroupnsMode?.trim()) {
      (
        hostConfig as import('dockerode').HostConfig & {
          CgroupnsMode?: string;
        }
      ).CgroupnsMode = spec.cgroupnsMode.trim();
    }

    for (;;) {
      try {
        return await this.createContainer(spec, hostConfig);
      } catch (error) {
        // Leave out the optional devices the host lacks and try again.
        const missing = this.missingOptionalDevices(error, optionalDevices);
        if (missing.length > 0) {
          optionalDevices = optionalDevices.filter(
            (device) => !missing.includes(device),
          );
          this.applyDevices(hostConfig, requiredDevices, optionalDevices);
          continue;
        }

        if (!this.engine.isResourceAlreadyExists(error)) {
          throw error;
        }

        const duplicate = await this.lifecycle.findContainerByName(
          spec.containerName,
          spec.applicationId,
        );
        if (duplicate) {
          return this.reuseExistingContainer(duplicate.Id, spec);
        }

        throw error;
      }
    }
  }

  async hostLoopDevices() {
    const blockDevices = await readdir('/sys/block').catch(() => null);
    if (!blockDevices || !(await this.sharesHostKernel())) return null;
    return loopDevicesOf(blockDevices);
  }

  /** Binder's device major on the engine's host, or null when it is unknown. */
  private async hostBinderMajor() {
    const devices = await readFile('/proc/devices', 'utf8').catch(() => null);
    if (!devices || !(await this.sharesHostKernel())) return null;
    return binderMajorOf(devices);
  }

  /** The orchestrator's `/proc` and `/sys` describe the engine's host only when both share a kernel. */
  private async sharesHostKernel() {
    const info = await this.engine.info();
    return info.KernelVersion?.trim() === release();
  }

  private optionalDevicesOf(
    spec: ApplicationContainerSpec,
    hostLoopDevices: string[],
  ) {
    const required = new Set(
      parseDockerDeviceMappings(spec.devices).map(
        (device) => device.PathOnHost,
      ),
    );
    const seen = new Set<string>();
    return parseDockerDeviceMappings([
      ...(spec.optionalDevices ?? []),
      ...redroidContainerProfileOptionalDevices(
        spec.securityProfile,
        hostLoopDevices,
      ),
    ]).filter((device) => {
      if (required.has(device.PathOnHost) || seen.has(device.PathOnHost))
        return false;
      seen.add(device.PathOnHost);
      return true;
    });
  }

  private async createContainer(
    spec: ApplicationContainerSpec,
    hostConfig: import('dockerode').HostConfig,
  ) {
    return this.engine.mutate(
      () =>
        this.engine.docker.createContainer({
          Image: spec.image,
          name: spec.containerName,
          Cmd: Array.isArray(spec.containerArgs)
            ? spec.containerArgs
            : parseCommandLine(spec.containerArgs),
          Env: withHostTimezoneEnv([
            `ADB_TCP_PORT=${spec.adbPort}`,
            `ANDROID_ADB_SERVER_PORT=${spec.adbPort}`,
            `PERSIST_ADB_TCP_PORT=${spec.adbPort}`,
          ]),
          ExposedPorts: {
            [`${spec.adbPort}/tcp`]: {},
          },
          Labels: {
            ...this.engine.labels(spec.applicationId, 'runtime'),
            [redroidContainerProfileLabel]: spec.securityProfile,
          },
          HostConfig: hostConfig,
          NetworkingConfig: {
            EndpointsConfig: {
              [spec.networkName]: spec.networkIpv4
                ? { IPAMConfig: { IPv4Address: spec.networkIpv4 } }
                : {},
            },
          },
        }),
      `Create application container ${spec.containerName}`,
      {
        resources: [
          dockerResource.container(spec.containerName),
          dockerResource.network(spec.networkName),
          ...(spec.volumeName ? [dockerResource.volume(spec.volumeName)] : []),
        ],
      },
    );
  }

  private async reuseExistingContainer(
    containerId: string,
    spec: ApplicationContainerSpec,
  ) {
    if (spec.requireMatchingConfiguration) {
      const inspect = await this.lifecycle.inspectContainer(containerId);
      const command = inspect.Config.Cmd ?? [];
      const expected = Array.isArray(spec.containerArgs)
        ? spec.containerArgs
        : (parseCommandLine(spec.containerArgs) ?? []);
      const cgroupnsMode = (inspect.HostConfig as { CgroupnsMode?: string })
        .CgroupnsMode;
      if (
        command.length !== expected.length ||
        !expected.every((arg, index) => arg === command[index]) ||
        (spec.cgroupnsMode?.trim() &&
          cgroupnsMode !== spec.cgroupnsMode.trim()) ||
        !runtimeDeviceMappingsMatch(
          (inspect.HostConfig.Devices ?? []) as DockerDeviceMapping[],
          {
            devices: spec.devices,
            optionalDevices: spec.optionalDevices,
            profile: spec.securityProfile,
          },
        ) ||
        redroidContainerProfileOf(inspect) !== spec.securityProfile ||
        (spec.networkIpv4 &&
          inspect.NetworkSettings?.Networks?.[spec.networkName]?.IPAMConfig
            ?.IPv4Address !== spec.networkIpv4)
      ) {
        throw new RequestRejectedError(
          'conflict',
          'An existing runtime container has a different configuration. Recreate the stopped application runtime and try again.',
        );
      }
    }
    return this.engine.docker.getContainer(containerId);
  }

  private applyDevices(
    hostConfig: import('dockerode').HostConfig,
    requiredDevices: DockerDeviceMapping[],
    optionalDevices: DockerDeviceMapping[],
  ) {
    const devices = [...requiredDevices, ...optionalDevices];
    if (devices.length) {
      hostConfig.Devices = devices;
      return;
    }

    delete hostConfig.Devices;
  }

  private missingOptionalDevices(
    error: unknown,
    optionalDevices: DockerDeviceMapping[],
  ) {
    const message = this.engine.errorMessage(error).toLowerCase();
    if (
      !message.includes('no such file') &&
      !message.includes('not found') &&
      !message.includes('stat')
    )
      return [];
    // Whole paths only: /dev/loop1 is not the /dev/loop10 an error names.
    const named = new Set(message.match(/\/dev\/[\w/-]+/g) ?? []);
    return optionalDevices.filter((device) =>
      named.has(device.PathOnHost.toLowerCase()),
    );
  }
}
