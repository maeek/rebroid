import { Injectable } from '@nestjs/common';
import type { ContainerInspectInfo } from 'dockerode';
import { readdir, readFile } from 'node:fs/promises';
import { release } from 'node:os';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { ApplicationContainerSpec } from '../../docker.types';
import { parseCommandLine } from '@rebroid/core/android/redroid-runtime';
import { DockerImageRuntimeService } from '../../images/services/docker-image-runtime.service';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerManagedContainerService } from './docker-managed-container.service';
import { withHostTimezoneEnv } from '../../utils/docker-container-env.utils';
import type { DockerContainerProvisioningPort } from '../../contracts/docker-container-provisioning.port';

import {
  parseDockerDeviceMappings,
  type DockerDeviceMapping,
} from '../../contracts/docker-device-mapping';
import { androidKind } from '../../contracts/resource-labels';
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

/** Turns an Android device into a managed container. */
@Injectable()
export class DockerContainerProvisioningService implements DockerContainerProvisioningPort {
  constructor(
    private readonly engine: DockerEngineService,
    images: DockerImageRuntimeService,
    lifecycle: DockerContainerLifecycleService,
    private readonly containers: DockerManagedContainerService = new DockerManagedContainerService(
      engine,
      images,
      lifecycle,
    ),
  ) {}

  async createApplicationContainer(spec: ApplicationContainerSpec) {
    const hostLoopDevices = isReducedProfile(spec.securityProfile)
      ? await this.hostLoopDevices()
      : null;
    const command = Array.isArray(spec.containerArgs)
      ? spec.containerArgs
      : parseCommandLine(spec.containerArgs);
    return this.containers.createContainer({
      owner: { kind: androidKind, id: spec.applicationId },
      component: 'runtime',
      name: spec.containerName,
      image: spec.image,
      command,
      env: withHostTimezoneEnv([
        `ADB_TCP_PORT=${spec.adbPort}`,
        `ANDROID_ADB_SERVER_PORT=${spec.adbPort}`,
        `PERSIST_ADB_TCP_PORT=${spec.adbPort}`,
      ]),
      exposedTcpPorts: [spec.adbPort],
      labels: { [redroidContainerProfileLabel]: spec.securityProfile },
      network: { name: spec.networkName, ipv4: spec.networkIpv4 },
      volumes: spec.persistentData
        ? [{ name: spec.volumeName, target: spec.dataMountPath }]
        : [],
      memoryBytes: spec.memoryLimitMb
        ? spec.memoryLimitMb * 1024 * 1024
        : undefined,
      cpus: spec.cpuLimitCpus ?? undefined,
      disableIpv6: spec.disableIpv6,
      requiredDevices: parseDockerDeviceMappings(spec.devices),
      optionalDevices: this.optionalDevicesOf(spec, hostLoopDevices ?? []),
      host: () => this.profileHostConfig(spec),
      securityOptions: spec.securityOptions ?? [],
      cgroupnsMode: spec.cgroupnsMode?.trim() || undefined,
      matches: spec.requireMatchingConfiguration
        ? (inspect) => this.hasConfiguration(inspect, spec, command ?? [])
        : undefined,
    });
  }

  private async profileHostConfig(spec: ApplicationContainerSpec) {
    const profile = redroidContainerProfileHostConfig(
      spec.securityProfile,
      spec.securityProfile === 'hardened'
        ? { binderMajor: await this.hostBinderMajor() }
        : undefined,
    );
    return { ...profile.hostConfig, SecurityOpt: profile.securityOptions };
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

  private hasConfiguration(
    inspect: ContainerInspectInfo,
    spec: ApplicationContainerSpec,
    expected: string[],
  ) {
    const command = inspect.Config.Cmd ?? [];
    const cgroupnsMode = (inspect.HostConfig as { CgroupnsMode?: string })
      .CgroupnsMode;
    return (
      command.length === expected.length &&
      expected.every((arg, index) => arg === command[index]) &&
      (!spec.cgroupnsMode?.trim() ||
        cgroupnsMode === spec.cgroupnsMode.trim()) &&
      runtimeDeviceMappingsMatch(
        (inspect.HostConfig.Devices ?? []) as DockerDeviceMapping[],
        {
          devices: spec.devices,
          optionalDevices: spec.optionalDevices,
          profile: spec.securityProfile,
        },
      ) &&
      redroidContainerProfileOf(inspect) === spec.securityProfile &&
      (!spec.networkIpv4 ||
        inspect.NetworkSettings?.Networks?.[spec.networkName]?.IPAMConfig
          ?.IPv4Address === spec.networkIpv4)
    );
  }
}
