import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type {
  ContainerUpdate,
  ContainerUpdateCheck,
  DockerContainerRow,
  DockerImageUpdateState,
  DockerListedContainer,
  StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import {
  isPinnedReference,
  managedOwnerOf,
  pinnedImageRefusal,
  taggedReference,
  type PlatformContainer,
} from '@rebroid/engine-adapter/contracts';
import { setTimeout as delay } from 'node:timers/promises';
import pLimit from 'p-limit';
import { abortable } from '../../../common/abortable';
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
import { ImageRegistryService } from '../../registry/image-registry.service';
import {
  containerUpdateOf,
  HostImages,
  type NamedImage,
  type RegistryQuestion,
} from '../../registry/image-update-state';

/** Few at once, because they share the engine's reads with every open page. */
const lookupsAtOnce = 3;
/** A list waits no longer than this for the states, and comes without them. */
const listPatienceMs = 2_000;
const pollMs = 1_000;

/** Where the containers of one host and their images are read. */
interface UpdateSource {
  containers(): Promise<PlatformContainer[]>;
  images(): Promise<readonly NamedImage[]>;
  inspect(containerId: string): Promise<unknown>;
}

/** What an update without anybody watching needs to know about a container. */
export type NewestImage =
  | { state: 'current' | 'unanswered' }
  /** The digests of the newest image, by which it is known again. */
  | { state: 'newer'; digests: readonly string[] }
  | { state: 'no-updates'; reason: string };

const notOrdinary =
  'This container is part of Rebroid or belongs to a machine, so it is not updated.';
const notPulled =
  'The image of this container did not come from a registry, so there is nothing newer for it.';

const nothingKnown: DockerImageUpdateState = {
  update: null,
  updateReference: null,
  updateCheckedAt: null,
};

export const hasEnded = ({ phase }: Pick<ContainerUpdate, 'phase'>) =>
  ['updated', 'unchanged', 'restored', 'failed'].includes(phase);

/** Machines and Rebroid's own services are updated in other ways. */
const canBeUpdated = ({
  labels,
  ownService,
}: Pick<DockerListedContainer, 'labels' | 'ownService'>) =>
  !ownService && managedOwnerOf(labels) === null;

/**
 * Finds containers whose image has a newer version, on the host or in its
 * registry, and updates them.
 */
@Injectable()
export class DockerContainerUpdateService implements OnModuleDestroy {
  /**
   * The image names of containers by id, for each host, where a list shows only
   * the id of an image whose name another has taken. They never change.
   */
  private readonly names = new Map<string, Map<string, Promise<string>>>();
  private readonly checks = new Map<string, Promise<ContainerUpdateCheck>>();
  /** The jobs that pull. Their end says what the registry has. */
  private readonly pulling = new Set<string>();
  private readonly limitLookups = pLimit(lookupsAtOnce);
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
    private readonly registry: ImageRegistryService,
  ) {}

  onModuleDestroy() {
    this.stopping.abort();
  }

  /** Adds what is known to all the containers of a host. */
  async withUpdates(
    hostId: string,
    rows: DockerListedContainer[],
  ): Promise<Omit<DockerContainerRow, 'usage' | 'automaticUpdate'>[]> {
    this.forgetOthers(hostId, rows);
    const states = await this.knownStates(hostId, rows.filter(canBeUpdated));
    return rows.map((row) => ({
      ...row,
      ...(states.get(row.id) ?? nothingKnown),
    }));
  }

  /** Asks the registries about the images of a host's containers, or joins a running check. */
  check(hostId: string): Promise<ContainerUpdateCheck> {
    const running = this.checks.get(hostId);
    if (running) return running;
    const check = this.runCheck(hostId).finally(() =>
      this.checks.delete(hostId),
    );
    this.checks.set(hostId, check);
    return check;
  }

  /** Asks the registries about some of the containers of a host. */
  async newestImages(
    hostId: string,
    containerIds: readonly string[],
  ): Promise<Map<string, NewestImage>> {
    const source = this.sourceOf(hostId);
    const [containers, rows] = await Promise.all([
      source.containers(),
      source.images(),
    ]);
    const images = new HostImages(rows);
    const asked = await Promise.all(
      containerIds.map(async (id) => {
        const container = containers.find((one) => one.id === id);
        if (!container) return { id, reason: notOrdinary };
        const reference = await this.referenceOf(
          hostId,
          container,
          source,
        ).catch(() => undefined);
        if (reference === undefined) return { id };
        if (reference === null) return { id, reason: pinnedImageRefusal };
        const question = images.updateQuestionOf(container, reference);
        return question
          ? { id, imageId: container.imageId, question }
          : { id, reason: notPulled };
      }),
    );
    await this.registry.ask(hostId, [
      asked.flatMap(({ question }) => question ?? []),
    ]);
    const answerOf = ({
      reason,
      imageId,
      question,
    }: (typeof asked)[number]): NewestImage => {
      if (reason) return { state: 'no-updates', reason };
      const digests =
        question && this.registry.newestDigestsOf(hostId, question.reference);
      if (!digests) return { state: 'unanswered' };
      return images.isOneOf(imageId, digests)
        ? { state: 'current' }
        : { state: 'newer', digests };
    };
    return new Map(asked.map((each) => [each.id, answerOf(each)]));
  }

  async start(
    hostId: string,
    containerId: string,
  ): Promise<StartedContainerUpdate> {
    if (!isLocalHost(hostId)) {
      const { ports } = this.hosts.remote(hostId);
      const started = await remoteChange(
        ports.containers.startUpdate({ hostId, id: containerId }),
      );
      this.pulling.add(started.id);
      return started;
    }
    return this.admission.admit('upload', async () => {
      await this.disk.assertRoom();
      const { id } =
        await this.containers.startPlatformContainerUpdate(containerId);
      this.pulling.add(id);
      this.trackUntilEnded(id);
      return { id };
    });
  }

  /** Makes a restore wait for an update or edit on Rebroid's own host, so that it does not stop it halfway. */
  trackUntilEnded(id: string) {
    this.admission.track(
      'upload',
      `container update ${id}`,
      this.untilEnded(id),
    );
  }

  /** Of an update or an edit. Only an update says what the registry has. */
  async progress(hostId: string, id: string): Promise<ContainerUpdate> {
    const update = isLocalHost(hostId)
      ? await this.containers.getPlatformContainerUpdate(id)
      : await remoteRead(
          this.hosts
            .remote(hostId)
            .ports.containers.updateProgress({ hostId, id }),
        );
    if (
      hasEnded(update) &&
      this.pulling.delete(id) &&
      update.phase !== 'failed'
    )
      await this.registry.notePull(hostId, update.image);
    return update;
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
        images: () => remoteRead(inventory.listImages()),
        inspect: async (id) =>
          (await remoteRead(ports.containers.inspect({ hostId, id }))).inspect,
      };
    }
    return {
      containers: async () => {
        const rows = await this.containers.listPlatformContainers();
        return (await this.access.markOwnServices(rows)).filter(canBeUpdated);
      },
      images: () => this.images.listPlatformImages(),
      inspect: async (id) =>
        (await this.containers.getPlatformContainerDetails(id)).inspect,
    };
  }

  /** What is known without a registry. A host that is slow costs a list its states, not its rows. */
  private async knownStates(
    hostId: string,
    containers: readonly DockerListedContainer[],
  ): Promise<Map<string, DockerImageUpdateState>> {
    if (containers.length === 0) return new Map();
    const patience = AbortSignal.timeout(listPatienceMs);
    try {
      const source = this.sourceOf(hostId);
      const images = new HostImages(await abortable(source.images(), patience));
      const recordOf = this.registry.recordsOf(hostId);
      return new Map(
        await Promise.all(
          containers.map(async (container) => {
            const reference = await abortable(
              this.referenceOf(hostId, container, source),
              patience,
            ).catch(() => null);
            return [
              container.id,
              reference === null
                ? nothingKnown
                : images.stateOf(container, reference, recordOf),
            ] as const;
          }),
        ),
      );
    } catch {
      return new Map();
    }
  }

  private async runCheck(hostId: string): Promise<ContainerUpdateCheck> {
    const source = this.sourceOf(hostId);
    const [containers, rows] = await Promise.all([
      source.containers(),
      source.images(),
    ]);
    const images = new HostImages(rows);
    const questions = await Promise.all(
      containers.map(async (container) => {
        const reference = await this.referenceOf(
          hostId,
          container,
          source,
        ).catch(() => null);
        return reference === null
          ? null
          : images.questionOf(container, reference);
      }),
    );
    const report = await this.registry.ask(hostId, [
      questions.filter(
        (question): question is RegistryQuestion =>
          question !== null && question !== 'replaced',
      ),
    ]);
    const recordOf = this.registry.recordsOf(hostId);
    const available = questions.filter(
      (question) => containerUpdateOf(question, recordOf) === 'available',
    ).length;
    return { ...report, available };
  }

  /** The name a container was created with, or null when it names one exact image. */
  private async referenceOf(
    hostId: string,
    { id, image }: Pick<PlatformContainer, 'id' | 'image'>,
    source: UpdateSource,
  ) {
    const name =
      isPinnedReference(image) && !image.includes('@')
        ? await this.nameOf(hostId, id, source)
        : image;
    return isPinnedReference(name) ? null : taggedReference(name);
  }

  private nameOf(hostId: string, id: string, source: UpdateSource) {
    const names = this.names.get(hostId) ?? new Map<string, Promise<string>>();
    this.names.set(hostId, names);
    const known = names.get(id);
    if (known) return known;
    const name = this.limitLookups(async () => {
      const { Config } = (await source.inspect(id)) as {
        Config: { Image: string };
      };
      return Config.Image;
    });
    names.set(id, name);
    // It is asked for again. The container may be gone, or its host away.
    name.catch(() => names.delete(id));
    return name;
  }

  private forgetOthers(hostId: string, rows: readonly { id: string }[]) {
    const names = this.names.get(hostId);
    if (!names) return;
    const present = new Set(rows.map(({ id }) => id));
    for (const id of names.keys()) if (!present.has(id)) names.delete(id);
  }
}
