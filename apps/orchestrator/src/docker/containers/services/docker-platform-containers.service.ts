import { Injectable } from '@nestjs/common';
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
import { platformContainerFromInspect } from '../../utils/platform-container.utils';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerResourceRuntimeService } from '../../resources/services/docker-resource-runtime.service';
import { DockerImageRuntimeMetadataService } from '../../images/services/docker-image-runtime-metadata.service';
import type {
  AdmitPlatformContainerChange,
  DockerPlatformContainersPort,
} from '../../contracts/docker-platform-containers.port';

const maxPlatformLogLines = 1_000;
const maxPlatformLogBytes = 2 * 1024 * 1024;
const fallbackPlatformLogLines = 20;
/** The service log browser reads more lines; each container's read keeps the newest that fit. */
const maxServiceContainerLogLines = 10_000;
const maxServiceContainerLogBytes = 8 * 1024 * 1024;

@Injectable()
export class DockerPlatformContainersService implements DockerPlatformContainersPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly resources: DockerResourceRuntimeService,
    private readonly inventory: DockerInventoryService,
    private readonly imageMetadata: DockerImageRuntimeMetadataService,
  ) {}

  listPlatformContainers(): Promise<PlatformContainer[]> {
    return this.engine.readForPage(() => this.inventory.listContainers());
  }

  async getPlatformContainerDetails(
    containerId: string,
  ): Promise<PlatformContainerDetails> {
    const container = this.engine.docker.getContainer(containerId);
    const inspect = await this.engine.read(
      () => container.inspect(),
      `Inspect platform container ${containerId}`,
    );
    const [containers, images, networks] = await Promise.all([
      this.inventory.listContainers(),
      this.inventory.listImages(),
      this.inventory.listNetworks(),
    ]);
    const live = platformContainerFromInspect(inspect);
    const listItem = containers.find((item) => item.id === live.id);
    const inventoryImage =
      images.find((image) => image.id === inspect.Image) ??
      images.find((image) => image.repoTags.includes(live.image));
    const relatedImage = inventoryImage
      ? await this.imageMetadata.enrichPlatformImage(inventoryImage, live.image)
      : null;
    const connectedNetworks = new Map(
      Object.entries(inspect.NetworkSettings?.Networks ?? {}),
    );

    return {
      container: {
        ...(listItem ?? live),
        state: live.state,
        status: listItem?.state === live.state ? listItem.status : live.status,
        networks: live.networks,
      },
      inspect,
      relatedImage,
      relatedNetworks: networks.filter((network) => {
        const connected = connectedNetworks.get(network.name);
        return (
          connected &&
          (!connected.NetworkID || connected.NetworkID === network.id)
        );
      }),
    };
  }

  async getPlatformContainerSummary(
    containerId: string,
  ): Promise<PlatformContainerSummary> {
    const inspect = await this.lifecycle.inspectContainer(containerId);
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
    } = platformContainerFromInspect(inspect);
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
      },
      startedAt: inspect.State?.StartedAt || null,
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

  async startPlatformContainer(containerId: string) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    if (target.applicationId) {
      throw new RequestRejectedError(
        'conflict',
        'Start device containers from their device so startup checks and policy apply.',
      );
    }
    await this.lifecycle.startContainer(target.id);
    return { id: containerId, started: true };
  }

  async stopPlatformContainer(
    containerId: string,
    admit: AdmitPlatformContainerChange,
  ) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    await admit(target, () => this.lifecycle.stopContainer(target.id));
    return { id: containerId, stopped: true };
  }

  async removePlatformContainer(
    containerId: string,
    force: boolean,
    admit: AdmitPlatformContainerChange,
  ) {
    const target = await this.resolvePlatformChangeTarget(containerId);
    await admit(target, () =>
      this.lifecycle.removeContainer(target.id, { force }),
    );
    return { id: containerId, removed: true };
  }

  private async resolvePlatformChangeTarget(containerId: string) {
    const inspect = await this.lifecycle.inspectContainer(containerId);
    const hostname = this.engine.orchestratorHostname;
    if (
      inspect.Id.startsWith(hostname) ||
      inspect.Config?.Hostname === hostname
    ) {
      throw new RequestRejectedError(
        'conflict',
        'The orchestrator container cannot change its own state.',
      );
    }
    const labels = inspect.Config?.Labels;
    return {
      id: inspect.Id,
      applicationId:
        labels?.['com.rebroid.managed'] === 'true'
          ? labels['com.rebroid.application-id'] || null
          : null,
    };
  }
}
