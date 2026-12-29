import { Inject, Injectable } from '@nestjs/common';
import type {
  DockerImageUpdateState,
  ImageUpdateCheck,
} from '@rebroid/core/contracts/docker';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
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
import { isLocalHost } from '../../hosts/docker-host-id';
import { remoteRead } from '../../hosts/remote-answers';
import {
  ImageRegistryService,
  isUnsupported,
} from '../../registry/image-registry.service';
import {
  imageUpdateOf,
  questionsOf,
  type NamedImage,
} from '../../registry/image-update-state';

/** Finds images that have a newer version under one of their names. */
@Injectable()
export class DockerImageUpdateService {
  private readonly checks = new Map<string, Promise<ImageUpdateCheck>>();

  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    private readonly registry: ImageRegistryService,
  ) {}

  /** Adds what is known to images of a host. */
  withUpdates<Image extends NamedImage>(
    hostId: string,
    images: readonly Image[],
  ): (Image & DockerImageUpdateState)[] {
    const recordOf = this.registry.recordsOf(hostId);
    return images.map((image) => ({
      ...image,
      ...imageUpdateOf(image, recordOf),
    }));
  }

  /** Asks the registries about every image of a host, or joins a running check. */
  check(hostId: string): Promise<ImageUpdateCheck> {
    const running = this.checks.get(hostId);
    if (running) return running;
    const check = this.runCheck(hostId).finally(() =>
      this.checks.delete(hostId),
    );
    this.checks.set(hostId, check);
    return check;
  }

  /**
   * Checks every host that is connected, one after the other, until each image
   * had its turn. A host that fails does not keep the others from theirs.
   */
  async checkEverywhere(): Promise<void> {
    const failed: string[] = [];
    for (const { id, name, state } of await this.hosts.list()) {
      if (state !== 'connected') continue;
      try {
        await this.checkFully(id);
      } catch (error) {
        // Its agent is older than update checks, which its page says already.
        if (!isUnsupported(error)) failed.push(name);
      }
    }
    if (failed.length > 0)
      throw new RequestRejectedError(
        'unavailable',
        `Could not check the images of: ${failed.join(', ')}.`,
      );
  }

  /** A check ends after a while and the next one goes on from there. */
  private async checkFully(hostId: string) {
    let left = Infinity;
    for (;;) {
      const { notReached } = await this.check(hostId);
      if (notReached === 0 || notReached >= left) return;
      left = notReached;
    }
  }

  private async runCheck(hostId: string): Promise<ImageUpdateCheck> {
    const { images, usedIds } = await this.read(hostId);
    const report = await this.registry.ask(hostId, [
      images.filter(({ id }) => usedIds.has(id)).flatMap(questionsOf),
      images.filter(({ id }) => !usedIds.has(id)).flatMap(questionsOf),
    ]);
    const available = this.withUpdates(hostId, images).filter(
      ({ update }) => update === 'available',
    ).length;
    return { ...report, available };
  }

  private async read(hostId: string) {
    const inventory = isLocalHost(hostId)
      ? null
      : this.hosts.remote(hostId).inventory;
    const [images, containers] = await Promise.all(
      inventory
        ? [
            remoteRead(inventory.listImages()),
            remoteRead(inventory.listContainers()),
          ]
        : [
            this.images.listPlatformImages(),
            this.containers.listPlatformContainers(),
          ],
    );
    return {
      images,
      usedIds: new Set(containers.map(({ imageId }) => imageId)),
    };
  }
}
