import { Injectable } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { isIPv4 } from 'node:net';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import type { DockerDeviceMapping } from '../../contracts/docker-device-mapping';
import {
  SubnetInUseError,
  type ManagedContainerListing,
  type ManagedContainerNetwork,
  type ManagedContainerSpec,
  type ManagedContainersPort,
  type ManagedContainerState,
} from '../../contracts/managed-containers.port';
import {
  belongsTo,
  managedOwnerOf,
  resourceLabels,
  type ManagedOwner,
} from '../../contracts/resource-labels';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerImageRuntimeService } from '../../images/services/docker-image-runtime.service';
import { createSubnetNetwork } from '../../networks/utils/create-subnet-network';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';

type Component = 'runtime' | 'network' | 'volume';
type Labels = Record<string, string> | null | undefined;

/** A managed container with the settings that only the docker module may use. */
interface ManagedContainerCreation extends ManagedContainerSpec {
  component: string;
  /**
   * The kind's own security and mounts, merged first. Asked for only when the
   * container does not exist yet.
   */
  host: () => Dockerode.HostConfig | Promise<Dockerode.HostConfig>;
  cgroupnsMode?: string;
  /**
   * Dockerode repeats a create request in its URL, which a proxy in front of
   * the engine may log. True sends it in the body alone.
   */
  secretEnv?: boolean;
  /** Whether an existing container of that name can be used for this request. */
  matches?: (inspect: Dockerode.ContainerInspectInfo) => boolean;
}

const cpuPeriod = 100_000;
/** What the engine answers for a container that never started. */
const neverStarted = '0001-01-01T00:00:00Z';

/** Dockerode's own notation for it, which its types omit. */
const inBodyOnly = (name: string, body: Dockerode.ContainerCreateOptions) =>
  ({ _query: { name }, _body: body }) as Dockerode.ContainerCreateOptions;

/** The kind is left out, because a missing one means Android. The caller checks the labels of each answer. */
const managedFilter = (ownerId?: string) => ({
  label: [
    `${resourceLabels.managed}=true`,
    ...(ownerId ? [`${resourceLabels.reference}=${ownerId}`] : []),
  ],
});

/** Creates the containers of every kind of machine, and is the public port for those outside Android. */
@Injectable()
export class DockerManagedContainerService implements ManagedContainersPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly images: DockerImageRuntimeService,
    private readonly lifecycle: DockerContainerLifecycleService,
  ) {}

  /** Creates the container, or returns the one of the same owner that has its name. */
  async createContainer(
    spec: ManagedContainerCreation,
  ): Promise<Dockerode.Container> {
    await this.images.ensureImage(spec.image);

    const existing = await this.reuseExistingContainer(spec);
    if (existing) return existing;

    const hostConfig = await this.hostConfigOf(spec);
    let { optionalDevices } = spec;
    this.applyDevices(hostConfig, spec.requiredDevices, optionalDevices);
    if (spec.cgroupnsMode) {
      (
        hostConfig as Dockerode.HostConfig & { CgroupnsMode?: string }
      ).CgroupnsMode = spec.cgroupnsMode;
    }

    for (;;) {
      try {
        return await this.sendCreate(spec, hostConfig);
      } catch (error) {
        // Leave out the optional devices the host lacks and try again.
        const missing = this.missingOptionalDevices(error, optionalDevices);
        if (missing.length > 0) {
          optionalDevices = optionalDevices.filter(
            (device) => !missing.includes(device),
          );
          this.applyDevices(hostConfig, spec.requiredDevices, optionalDevices);
          continue;
        }

        if (!this.engine.isResourceAlreadyExists(error)) {
          throw error;
        }

        const duplicate = await this.reuseExistingContainer(spec);
        if (duplicate) return duplicate;

        throw error;
      }
    }
  }

  async create(spec: ManagedContainerSpec) {
    const { owner, name, memoryBytes } = spec;
    const taken = await this.lifecycle.findContainerByName(name);
    if (taken) this.assertOwn('runtime', name, taken, owner);
    // The engine creates a missing volume by itself, without labels.
    this.assertOwn(
      'network',
      spec.network.name,
      await this.findNetwork(spec.network.name),
      owner,
    );
    for (const volume of spec.volumes) {
      this.assertOwn(
        'volume',
        volume.name,
        await this.findVolume(volume.name),
        owner,
      );
    }
    const container = await this.createContainer({
      ...spec,
      component: 'runtime',
      secretEnv: true,
      host: () => (memoryBytes ? { MemorySwap: memoryBytes } : {}),
      matches: ({ Config }) => {
        this.assertOwn('runtime', name, Config, owner);
        return true;
      },
    });
    return container.id;
  }

  async start(owner: ManagedOwner) {
    const [container] = await this.containersOf(owner);
    if (!container) {
      throw new RequestRejectedError(
        'not_found',
        'This machine has no container.',
      );
    }
    await this.lifecycle.startContainer(container.Id);
  }

  async stop(owner: ManagedOwner, timeoutSeconds: number) {
    for (const container of await this.containersOf(owner)) {
      await this.lifecycle.stopContainer(container.Id, timeoutSeconds);
    }
  }

  async remove(owner: ManagedOwner) {
    for (const container of await this.containersOf(owner)) {
      // Only the volumes that the engine made for the image itself, which nothing
      // finds again. A volume with a name stays.
      await this.lifecycle.removeContainer(container.Id, {
        removeVolumes: true,
      });
    }
  }

  async inspect(owner: ManagedOwner): Promise<ManagedContainerState | null> {
    const [container] = await this.containersOf(owner);
    if (!container) return null;
    const inspect = await this.orNull(() =>
      this.lifecycle.inspectContainer(container.Id),
    );
    if (!inspect) return null;
    const { State, Config, HostConfig, NetworkSettings } = inspect;
    const address =
      NetworkSettings?.Networks?.[HostConfig.NetworkMode ?? '']?.IPAddress;
    return {
      containerId: inspect.Id,
      startedAt:
        State.StartedAt && State.StartedAt !== neverStarted
          ? State.StartedAt
          : null,
      running: State.Running && !State.Restarting,
      address: address && isIPv4(address) ? address : null,
      imageDigest: /@(sha256:[a-f0-9]{64})$/.exec(Config.Image)?.[1] ?? null,
      env: Config.Env ?? [],
    };
  }

  async list(kind: string): Promise<ManagedContainerListing[]> {
    const containers = await this.listContainers(`of kind ${kind}`);
    return containers.flatMap(({ Id, Names, State, Labels }) => {
      const owner = managedOwnerOf(Labels);
      if (owner?.kind !== kind || !this.isOwn(Labels, owner, 'runtime'))
        return [];
      return {
        ownerId: owner.id,
        containerId: Id,
        name: Names[0]?.replace(/^\//, '') ?? '',
        // As in an inspect, a paused container counts as running.
        running: State === 'running' || State === 'paused',
      };
    });
  }

  async createNetwork(owner: ManagedOwner, network: ManagedContainerNetwork) {
    if (await this.keepExistingNetwork(owner, network)) return;
    try {
      await createSubnetNetwork(this.engine, owner, network);
    } catch (error) {
      if (
        error instanceof SubnetInUseError ||
        !this.engine.isResourceAlreadyExists(error) ||
        !(await this.keepExistingNetwork(owner, network))
      )
        throw error;
    }
  }

  async removeNetwork(owner: ManagedOwner) {
    const networks = await this.engine.read(
      (signal) =>
        this.engine.docker.listNetworks({
          abortSignal: signal,
          filters: managedFilter(owner.id),
        }),
      `List networks of ${owner.kind} ${owner.id}`,
    );
    for (const { Id, Name, Labels } of networks) {
      if (!this.isOwn(Labels, owner, 'network')) continue;
      await this.orNull(() =>
        this.engine.mutate(
          () => this.engine.docker.getNetwork(Id).remove() as Promise<unknown>,
          `Remove network ${Name}`,
          {
            resources: [
              dockerResource.network(Name),
              dockerResource.network(Id),
            ],
          },
        ),
      );
    }
  }

  async createVolume(owner: ManagedOwner, name: string) {
    let volume = await this.findVolume(name);
    if (!volume) {
      await this.engine.mutate(
        () =>
          this.engine.docker.createVolume({
            Name: name,
            Labels: this.engine.labels(owner, 'volume'),
          }),
        `Create volume ${name}`,
        { resources: [dockerResource.volume(name)] },
      );
      // The engine answers with an existing volume of that name instead of failing.
      volume = await this.findVolume(name);
    }
    this.assertOwn('volume', name, volume, owner);
  }

  async removeVolume(owner: ManagedOwner, name: string) {
    const volume = await this.findVolume(name);
    if (!volume) return;
    this.assertOwn('volume', name, volume, owner);
    await this.orNull(() =>
      this.engine.mutate(
        async () => {
          // A running volume helper keeps the volume in use until it exits.
          await this.engine.volumeHolds.released(name);
          await this.engine.docker.getVolume(name).remove();
        },
        `Remove volume ${name}`,
        { resources: [dockerResource.volume(name)] },
      ),
    );
  }

  private async hostConfigOf(spec: ManagedContainerCreation) {
    const { SecurityOpt = [], ...host } = await spec.host();
    const hostConfig: Dockerode.HostConfig = {
      ...host,
      NetworkMode: spec.network.name,
      PublishAllPorts: false,
      AutoRemove: false,
      RestartPolicy: {
        Name: 'no',
      },
    };

    if (spec.dnsServers?.length) hostConfig.Dns = spec.dnsServers;

    if (spec.volumes.length) {
      hostConfig.Mounts = [
        ...(host.Mounts ?? []),
        ...spec.volumes.map(({ name, target }) => ({
          Type: 'volume' as const,
          Source: name,
          Target: target,
        })),
      ];
    }

    if (spec.memoryBytes) hostConfig.Memory = spec.memoryBytes;

    if (spec.cpus) {
      hostConfig.CpuPeriod = cpuPeriod;
      hostConfig.CpuQuota = Math.max(1, Math.trunc(spec.cpus * cpuPeriod));
      hostConfig.CpuShares = Math.max(2, Math.trunc(spec.cpus * 1024));
    }

    if (spec.disableIpv6) {
      hostConfig.Sysctls = {
        'net.ipv6.conf.all.disable_ipv6': '1',
        'net.ipv6.conf.default.disable_ipv6': '1',
      };
    }

    const securityOptions = [
      ...new Set([...SecurityOpt, ...spec.securityOptions]),
    ];
    if (securityOptions.length) hostConfig.SecurityOpt = securityOptions;

    if (spec.shmBytes) hostConfig.ShmSize = spec.shmBytes;
    if (spec.pidsLimit) hostConfig.PidsLimit = spec.pidsLimit;
    if (spec.capDrop) hostConfig.CapDrop = spec.capDrop;
    if (spec.capAdd) hostConfig.CapAdd = spec.capAdd;
    if (spec.logLimit) {
      hostConfig.LogConfig = {
        Type: 'json-file',
        Config: {
          'max-size': spec.logLimit.maxSize,
          'max-file': String(spec.logLimit.maxFiles),
        },
      };
    }
    return hostConfig;
  }

  private sendCreate(
    spec: ManagedContainerCreation,
    hostConfig: Dockerode.HostConfig,
  ) {
    const { name, network } = spec;
    const options: Dockerode.ContainerCreateOptions = {
      Image: spec.image,
      name,
      Cmd: spec.command,
      Env: spec.env,
      ExposedPorts: Object.fromEntries(
        spec.exposedTcpPorts.map((port) => [`${port}/tcp`, {}]),
      ),
      Labels: {
        ...this.engine.labels(spec.owner, spec.component),
        ...spec.labels,
      },
      HostConfig: hostConfig,
      NetworkingConfig: {
        EndpointsConfig: {
          [network.name]: network.ipv4
            ? { IPAMConfig: { IPv4Address: network.ipv4 } }
            : {},
        },
      },
    };
    return this.engine.mutate(
      () =>
        this.engine.docker.createContainer(
          spec.secretEnv ? inBodyOnly(name, options) : options,
        ),
      `Create container ${name}`,
      {
        resources: [
          dockerResource.container(name),
          dockerResource.network(network.name),
          ...spec.volumes.map((volume) => dockerResource.volume(volume.name)),
        ],
      },
    );
  }

  private async reuseExistingContainer(spec: ManagedContainerCreation) {
    const existing = await this.lifecycle.findContainerByName(
      spec.name,
      spec.owner,
    );
    if (!existing) return undefined;
    if (
      spec.matches &&
      !spec.matches(await this.lifecycle.inspectContainer(existing.Id))
    ) {
      throw new RequestRejectedError(
        'conflict',
        'An existing runtime container has a different configuration. Recreate the stopped application runtime and try again.',
      );
    }
    return this.engine.docker.getContainer(existing.Id);
  }

  private applyDevices(
    hostConfig: Dockerode.HostConfig,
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

  private async containersOf(owner: ManagedOwner) {
    const containers = await this.listContainers(
      `of ${owner.kind} ${owner.id}`,
      owner.id,
    );
    return containers.filter(({ Labels }) =>
      this.isOwn(Labels, owner, 'runtime'),
    );
  }

  private listContainers(description: string, ownerId?: string) {
    return this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: managedFilter(ownerId),
        }),
      `List containers ${description}`,
    );
  }

  private async keepExistingNetwork(
    owner: ManagedOwner,
    { name, subnet, gateway }: ManagedContainerNetwork,
  ) {
    const network = await this.findNetwork(name);
    if (!network) return false;
    this.assertOwn('network', name, network, owner);
    const [config] = network.IPAM?.Config ?? [];
    if (config?.Subnet !== subnet || config.Gateway !== gateway) {
      throw new RequestRejectedError(
        'conflict',
        `Docker network ${name} exists with another subnet. Remove it and try again.`,
      );
    }
    return true;
  }

  private async findNetwork(name: string) {
    const networks = await this.engine.read(
      (signal) =>
        this.engine.docker.listNetworks({
          abortSignal: signal,
          filters: { name: [name] },
        }),
      `List networks while finding ${name}`,
    );
    return networks.find((network) => network.Name === name) ?? null;
  }

  private findVolume(name: string) {
    return this.orNull(() =>
      this.engine.read(
        (signal) =>
          this.engine.docker.getVolume(name).inspect({ abortSignal: signal }),
        `Inspect volume ${name}`,
      ),
    );
  }

  /** Null when the engine answered that it does not have the resource. */
  private async orNull<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }

  private isOwn(labels: Labels, owner: ManagedOwner, component: Component) {
    return (
      belongsTo(labels, owner) &&
      labels?.[resourceLabels.component] === component &&
      labels[resourceLabels.prefix] === this.engine.resourcePrefix
    );
  }

  private assertOwn(
    component: Component,
    name: string,
    resource: { Labels?: Labels } | null,
    owner: ManagedOwner,
  ) {
    if (resource && this.isOwn(resource.Labels, owner, component)) return;
    const what = component === 'runtime' ? 'container' : component;
    throw new RequestRejectedError(
      'conflict',
      resource
        ? `Docker ${what} ${name} does not belong to this machine. Remove or rename it and try again.`
        : `Docker ${what} ${name} does not exist.`,
    );
  }
}
