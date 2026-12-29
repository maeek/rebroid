import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type {
  ContainerUpdate,
  ContainerUpdateCheck,
  DockerContainerRow,
  DockerListedContainer,
  StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import {
  EngineError,
  isPinnedReference,
  taggedReference,
  type PlatformContainer,
} from '@rebroid/engine-adapter/contracts';
import { setTimeout as delay } from 'node:timers/promises';
import { mapWithConcurrency } from '../../../common/map-with-concurrency';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../../docker/contracts/docker-container-access.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../../docker/contracts/docker-platform-containers.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';
import { isLocalHost } from '../../hosts/docker-host-id';
import { remoteChange, remoteRead } from '../../hosts/remote-answers';

/** Few at once, because they share the engine's reads with every open page. */
const checksAtOnce = 3;
const checkTimeoutMs = 90_000;
const pollMs = 1_000;

type UpdateState = NonNullable<DockerContainerRow['update']>;

/** What a check asks one host. */
interface UpdateSource {
  /** The containers an update may be offered for. */
  containers(): Promise<PlatformContainer[]>;
  images(): Promise<{ id: string; repoDigests: string[] }[]>;
  inspect(containerId: string): Promise<unknown>;
  registryDigest(reference: string, signal: AbortSignal): Promise<string>;
}

const hasEnded = ({ phase }: Pick<ContainerUpdate, 'phase'>) =>
  ['updated', 'unchanged', 'restored', 'failed'].includes(phase);

const digestOf = (repoDigest: string) =>
  repoDigest.slice(repoDigest.lastIndexOf('@') + 1);

/** An agent that is older than updates. Every further answer would be the same. */
const isUnsupported = (error: unknown) =>
  error instanceof Error &&
  error.cause instanceof EngineError &&
  error.cause.kind === 'unsupported';

/**
 * Finds containers whose image has a newer version in its registry, and
 * updates them. A registry is asked only when an administrator wants to know,
 * and what it said is kept until Rebroid restarts.
 */
@Injectable()
export class DockerContainerUpdateService implements OnModuleDestroy {
  /** By host, then by the id of the container, whose image never changes. */
  private readonly states = new Map<string, Map<string, UpdateState>>();
  private readonly checks = new Map<string, Promise<ContainerUpdateCheck>>();
  private readonly stopping = new AbortController();

  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
  ) {}

  onModuleDestroy() {
    this.stopping.abort();
  }

  /** Adds what is known to all the containers of a host. */
  withUpdates(
    hostId: string,
    rows: DockerListedContainer[],
  ): Omit<DockerContainerRow, 'usage'>[] {
    const states = this.states.get(hostId);
    if (states) {
      const present = new Set(rows.map(({ id }) => id));
      for (const id of states.keys()) if (!present.has(id)) states.delete(id);
    }
    return rows.map((row) => ({ ...row, update: states?.get(row.id) ?? null }));
  }

  /** Asks the registries about every image of a host, or joins a running check. */
  check(hostId: string): Promise<ContainerUpdateCheck> {
    const running = this.checks.get(hostId);
    if (running) return running;
    const check = this.runCheck(hostId).finally(() =>
      this.checks.delete(hostId),
    );
    this.checks.set(hostId, check);
    return check;
  }

  async start(
    hostId: string,
    containerId: string,
  ): Promise<StartedContainerUpdate> {
    if (!isLocalHost(hostId)) {
      const { ports } = this.hosts.remote(hostId);
      return remoteChange(
        ports.containers.startUpdate({ hostId, id: containerId }),
      );
    }
    return this.admission.admit('upload', async () => {
      await this.disk.assertRoom();
      const { id } =
        await this.containers.startPlatformContainerUpdate(containerId);
      // A restore waits for it, and does not stop it halfway.
      this.admission.track(
        'upload',
        `container update ${id}`,
        this.untilEnded(id),
      );
      return { id };
    });
  }

  async progress(hostId: string, id: string): Promise<ContainerUpdate> {
    const update = isLocalHost(hostId)
      ? await this.containers.getPlatformContainerUpdate(id)
      : await remoteRead(
          this.hosts
            .remote(hostId)
            .ports.containers.updateProgress({ hostId, id }),
        );
    if (update.phase === 'updated' || update.phase === 'unchanged')
      this.statesOf(hostId).set(update.containerId, 'current');
    return update;
  }

  private statesOf(hostId: string) {
    const states = this.states.get(hostId) ?? new Map<string, UpdateState>();
    this.states.set(hostId, states);
    return states;
  }

  private async untilEnded(id: string) {
    const { signal } = this.stopping;
    try {
      while (!hasEnded(await this.containers.getPlatformContainerUpdate(id)))
        await delay(pollMs, undefined, { signal });
    } catch {
      // Rebroid stops, or the update is long over.
    }
  }

  private sourceOf(hostId: string): UpdateSource {
    if (!isLocalHost(hostId)) {
      const { ports, inventory } = this.hosts.remote(hostId);
      return {
        containers: async () =>
          (await remoteRead(inventory.listContainers())).filter(
            ({ kind }) => kind === null,
          ),
        images: () => remoteRead(ports.images.list(hostId)),
        inspect: async (id) =>
          (await remoteRead(ports.containers.inspect({ hostId, id }))).inspect,
        registryDigest: (reference, signal) =>
          remoteRead(ports.images.registryDigest(hostId, reference, signal)),
      };
    }
    return {
      containers: async () => {
        const rows = await this.containers.listPlatformContainers();
        return (await this.access.markOwnServices(rows)).filter(
          ({ kind, ownService }) => kind === null && !ownService,
        );
      },
      images: () => this.images.listPlatformImages(),
      inspect: async (id) =>
        (await this.containers.getPlatformContainerDetails(id)).inspect,
      registryDigest: (reference, signal) =>
        this.images.readRegistryDigest(reference, signal),
    };
  }

  private async runCheck(hostId: string): Promise<ContainerUpdateCheck> {
    const source = this.sourceOf(hostId);
    const signal = AbortSignal.any([
      this.stopping.signal,
      AbortSignal.timeout(checkTimeoutMs),
    ]);
    const [containers, images] = await Promise.all([
      source.containers(),
      source.images(),
    ]);
    const digests = new Map(
      images.map(({ id, repoDigests }) => [id, repoDigests.map(digestOf)]),
    );
    // One built on the host has no digest, and the registry's may be another image.
    const candidates = (
      await mapWithConcurrency(
        containers.filter(({ imageId }) => digests.get(imageId)?.length),
        checksAtOnce,
        async (container) => ({
          id: container.id,
          digests: digests.get(container.imageId) ?? [],
          reference: await this.referenceOf(container, source),
        }),
      )
    ).filter(({ reference }) => !isPinnedReference(reference));

    const references = [
      ...new Set(candidates.map(({ reference }) => reference)),
    ];
    const newest = new Map(
      await mapWithConcurrency(references, checksAtOnce, async (reference) => {
        try {
          return [
            reference,
            await source.registryDigest(reference, signal),
          ] as const;
        } catch (error) {
          if (isUnsupported(error)) throw error;
          return [reference, null] as const;
        }
      }),
    );

    const states = this.statesOf(hostId);
    for (const { id } of containers) states.delete(id);
    let available = 0;
    for (const { id, digests: own, reference } of candidates) {
      const digest = newest.get(reference);
      if (!digest) continue;
      const isCurrent = own.includes(digest);
      states.set(id, isCurrent ? 'current' : 'available');
      if (!isCurrent) available += 1;
    }
    return {
      checked: references.length,
      available,
      failed: [...newest.values()].filter((digest) => digest === null).length,
    };
  }

  /** A list shows the id of an image whose name another image has taken since. */
  private async referenceOf(
    { id, image }: PlatformContainer,
    source: UpdateSource,
  ) {
    if (image.includes('@')) return image;
    if (!isPinnedReference(image)) return taggedReference(image);
    try {
      const { Config } = (await source.inspect(id)) as {
        Config?: { Image?: string };
      };
      const name = Config?.Image ?? image;
      return isPinnedReference(name) ? name : taggedReference(name);
    } catch {
      // It was removed in the meantime.
      return image;
    }
  }
}
