import { Inject, Injectable } from '@nestjs/common';
import type {
  ContainerSettings,
  CopyContainer,
} from '@rebroid/core/contracts/docker';
import {
  LOCAL_ENGINE_HOST,
  EngineError,
  type ContainerChangeTarget,
  type ContainerEdit,
  type EngineInspect,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import type Dockerode from 'dockerode';
import {
  RequestRejectedError,
  isRequestRejection,
} from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  ContainerLogEntry,
  PlatformContainer,
  PlatformContainerDetails,
  PlatformContainerLog,
  PlatformContainerSummary,
} from '../../docker.types';
import { fromLocalEngine, localEngineFailure } from '../../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS, localRef } from '../../hosts/local-engine-ports';
import { DockerContainerAccessService } from './docker-container-access.service';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerResourceRuntimeService } from '../../resources/services/docker-resource-runtime.service';
import { DockerImageRuntimeMetadataService } from '../../images/services/docker-image-runtime-metadata.service';
import type {
  AdmitPlatformContainerChange,
  DockerPlatformContainersPort,
  PlatformContainerAction,
} from '../../contracts/docker-platform-containers.port';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../../contracts/managed-runtimes.port';
import { androidKind, platformKind } from '../../contracts/resource-labels';

const maxPlatformLogLines = 1_000;
const maxPlatformLogBytes = 2 * 1024 * 1024;
const fallbackPlatformLogLines = 20;
/** The service log browser reads more lines; each container's read keeps the newest that fit. */
const maxServiceContainerLogLines = 10_000;
const maxServiceContainerLogBytes = 8 * 1024 * 1024;

/**
 * Hides the values of the environment of a machine other than an Android
 * device. They may hold secrets that no answer shows.
 */
const withoutSecrets = (
  inspect: EngineInspect,
  kind: string | null,
): EngineInspect => {
  if (kind === null || kind === androidKind || kind === platformKind)
    return inspect;
  const { Config } = inspect as unknown as Dockerode.ContainerInspectInfo;
  const Env = (Config?.Env ?? []).map(
    (entry) => `${entry.split('=', 1)[0]}=(hidden)`,
  );
  return { ...inspect, Config: { ...Config, Env } };
};

@Injectable()
export class DockerPlatformContainersService implements DockerPlatformContainersPort {
  constructor(
    private readonly engine: DockerEngineService,
    @Inject(LOCAL_ENGINE_PORTS) private readonly ports: EnginePorts,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly resources: DockerResourceRuntimeService,
    private readonly imageMetadata: DockerImageRuntimeMetadataService,
    @Inject(MANAGED_RUNTIMES)
    private readonly runtimes: readonly ManagedRuntimeOwner[],
    private readonly access: DockerContainerAccessService,
  ) {}

  listPlatformContainers(): Promise<PlatformContainer[]> {
    return this.engine.readForPage(() =>
      fromLocalEngine(this.ports.containers.list(LOCAL_ENGINE_HOST)),
    );
  }

  async getPlatformContainerDetails(
    containerId: string,
  ): Promise<PlatformContainerDetails> {
    const { container: live, inspect } = await fromLocalEngine(
      this.ports.containers.inspect(localRef(containerId)),
    );
    const [[containers, images, networks], access] = await Promise.all([
      fromLocalEngine(
        Promise.all([
          this.ports.containers.list(LOCAL_ENGINE_HOST),
          this.ports.images.list(LOCAL_ENGINE_HOST),
          this.ports.networks.list(LOCAL_ENGINE_HOST),
        ]),
      ),
      this.access.of(inspect as unknown as Dockerode.ContainerInspectInfo),
    ]);
    const listItem = containers.find((item) => item.id === live.id);
    const inventoryImage =
      images.find((image) => image.id === live.imageId) ??
      images.find((image) => image.repoTags.includes(live.image));
    const relatedImage = inventoryImage
      ? await this.imageMetadata.enrichPlatformImage(inventoryImage, live.image)
      : null;
    const { NetworkSettings: settings } =
      inspect as unknown as Dockerode.ContainerInspectInfo;
    const connectedNetworks = new Map(Object.entries(settings?.Networks ?? {}));

    return {
      container: {
        ...(listItem ?? live),
        state: live.state,
        status: listItem?.state === live.state ? listItem.status : live.status,
        networks: live.networks,
      },
      inspect: withoutSecrets(inspect, live.kind),
      relatedImage,
      relatedNetworks: networks.filter((network) => {
        const connected = connectedNetworks.get(network.name);
        return (
          connected &&
          (!connected.NetworkID || connected.NetworkID === network.id)
        );
      }),
      access,
    };
  }

  async getPlatformContainerSummary(
    containerId: string,
  ): Promise<PlatformContainerSummary> {
    const { container, startedAt } = await fromLocalEngine(
      this.ports.containers.summary(localRef(containerId)),
    );
    const {
      id,
      shortId,
      names,
      state,
      managed,
      orphaned,
      kind,
      applicationId,
      component,
      labels,
    } = container;
    return {
      container: {
        id,
        shortId,
        names,
        state,
        managed,
        orphaned,
        kind,
        applicationId,
        component,
        labels,
      },
      startedAt,
    };
  }

  /**
   * Reads the newest log lines. A window limits them to lines written in the
   * last `sinceSeconds`, measured on this host's clock. Callers validate the
   * tail and window; the tail is capped here.
   */
  async getPlatformContainerLogs(
    containerId: string,
    tail = 500,
    sinceSeconds?: number,
  ): Promise<PlatformContainerLog> {
    const since =
      sinceSeconds === undefined
        ? undefined
        : Math.floor(Date.now() / 1000) - sinceSeconds;
    const read = (lines: number) =>
      this.lifecycle.getBoundedContainerLogEntries(containerId, {
        tail: lines,
        maxBytes: maxPlatformLogBytes,
        ...(since === undefined ? {} : { since }),
      });
    const lineLimit = Math.min(tail, maxPlatformLogLines);
    const entries = await read(lineLimit).catch((error: unknown) => {
      if (
        !isRequestRejection(error, 'too_large') ||
        lineLimit <= fallbackPlatformLogLines
      )
        throw error;
      return read(fallbackPlatformLogLines);
    });
    return {
      source: 'container',
      collectedAt: new Date().toISOString(),
      entries,
    };
  }

  getServiceContainerLogEntries(
    containerId: string,
    tail: number,
    sinceSeconds?: number,
  ): Promise<ContainerLogEntry[]> {
    return this.lifecycle.getNewestContainerLogEntries(containerId, {
      tail: Math.min(tail, maxServiceContainerLogLines),
      maxBytes: maxServiceContainerLogBytes,
      ...(sinceSeconds === undefined
        ? {}
        : { since: Math.floor(Date.now() / 1000) - sinceSeconds }),
    });
  }

  getPlatformContainerStats(containerId: string) {
    return this.resources.getContainerResourceUsage(containerId);
  }

  measurePlatformContainers() {
    return fromLocalEngine(this.ports.containers.usage(LOCAL_ENGINE_HOST));
  }

  getPlatformContainerProcesses(containerId: string) {
    return fromLocalEngine(
      this.ports.containers.processes(localRef(containerId)),
    );
  }

  async startPlatformContainer(containerId: string) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    if (target.kind === androidKind) {
      throw new RequestRejectedError(
        'conflict',
        'Start device containers from their device so startup checks and policy apply.',
      );
    }
    if (target.kind !== null) {
      throw new RequestRejectedError(
        'conflict',
        'Rebroid manages this container, so it cannot be started here.',
      );
    }
    await fromLocalEngine(this.ports.containers.start(localRef(target.id)));
    return { id: containerId, started: true };
  }

  async changePlatformContainer(
    containerId: string,
    action: PlatformContainerAction,
  ) {
    const id = await this.ordinaryContainer(containerId);
    await fromLocalEngine(this.ports.containers[action](localRef(id)));
    return { id: containerId, changed: true };
  }

  async renamePlatformContainer(containerId: string, name: string) {
    const id = await this.ordinaryContainer(containerId);
    await fromLocalEngine(this.ports.containers.rename(localRef(id), name));
    return { id: containerId, changed: true };
  }

  async startPlatformContainerUpdate(containerId: string) {
    const id = await this.ordinaryContainer(containerId);
    return fromLocalEngine(this.ports.containers.startUpdate(localRef(id)));
  }

  getPlatformContainerUpdate(updateId: string) {
    return fromLocalEngine(
      this.ports.containers.updateProgress(localRef(updateId)),
    );
  }

  async getPlatformContainerSettings(
    containerId: string,
  ): Promise<ContainerSettings> {
    try {
      const id = await this.ordinaryContainer(containerId);
      return await fromLocalEngine(
        this.ports.containers.settings(localRef(id)),
      );
    } catch (error) {
      if (!isRequestRejection(error, 'conflict')) throw error;
      const { message } = error;
      return { editRefusal: message, copyRefusal: message, values: null };
    }
  }

  async startPlatformContainerEdit(containerId: string, edit: ContainerEdit) {
    const id = await this.ordinaryContainer(containerId);
    return fromLocalEngine(this.ports.containers.startEdit(localRef(id), edit));
  }

  async copyPlatformContainer(containerId: string, copy: CopyContainer) {
    const id = await this.ordinaryContainer(containerId);
    return fromLocalEngine(this.ports.containers.copy(localRef(id), copy));
  }

  /** The full id of a container that is neither a machine's nor Rebroid's own. */
  async ordinaryContainer(containerId: string) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    if (target.kind === androidKind)
      throw new RequestRejectedError(
        'conflict',
        'This container belongs to a device. Change the device instead.',
      );
    const access = await this.access.read(target.id);
    if (!access)
      throw new RequestRejectedError(
        'conflict',
        'Rebroid cannot tell which containers are its own, so it changes none.',
      );
    if (access.ownService || target.kind !== null)
      throw new RequestRejectedError(
        'conflict',
        'This container is part of Rebroid, so it cannot be changed here.',
      );
    return target.id;
  }

  async stopPlatformContainer(
    containerId: string,
    admit: AdmitPlatformContainerChange,
  ) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    await admit(this.admittedTarget(target), () =>
      this.untilGone(this.ports.containers.stop(localRef(target.id))),
    );
    return { id: containerId, stopped: true };
  }

  async removePlatformContainer(
    containerId: string,
    force: boolean,
    admit: AdmitPlatformContainerChange,
  ) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    await admit(this.admittedTarget(target), () =>
      this.untilGone(
        this.ports.containers.remove(localRef(target.id), { force }),
      ),
    );
    return { id: containerId, removed: true };
  }

  /**
   * Finds the container a change is for. One of a machine of another kind than
   * Android is changed through that machine, for as long as it exists.
   */
  private async resolvePlatformChangeTarget(containerId: string) {
    const target = await fromLocalEngine(
      this.ports.containers.changeTarget(localRef(containerId)),
    );
    if (target.refusal !== null)
      throw new RequestRejectedError('conflict', target.refusal);
    if (target.kind !== androidKind && (await this.hasMachine(target))) {
      throw new RequestRejectedError(
        'conflict',
        'This container belongs to a machine in Rebroid. Start, stop or remove the machine instead.',
      );
    }
    return target;
  }

  /** A kind without an owner, such as Rebroid's own services, has no machines. */
  private async hasMachine({ kind, applicationId }: ContainerChangeTarget) {
    const owner = this.runtimes.find((runtime) => runtime.kind === kind);
    if (!owner || applicationId === null) return false;
    return (await owner.findExistingIds([applicationId])).has(applicationId);
  }

  /** Only a device takes part in a change of its containers. */
  private admittedTarget({ id, kind, applicationId }: ContainerChangeTarget) {
    return { id, applicationId: kind === androidKind ? applicationId : null };
  }

  /** A container that is gone by the time it is changed is what was asked for. */
  private async untilGone(change: Promise<void>) {
    try {
      await change;
    } catch (error) {
      if (error instanceof EngineError && error.kind === 'not-found') return;
      throw localEngineFailure(error);
    }
  }
}
