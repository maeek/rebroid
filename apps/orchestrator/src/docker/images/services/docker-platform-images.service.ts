import { Inject, Injectable } from '@nestjs/common';
import {
  LOCAL_ENGINE_HOST,
  isEngineUnavailable,
  type EnginePorts,
  type PlatformImage as EngineImage,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { PlatformImage, PlatformImageDetails } from '../../docker.types';
import { fromLocalEngine } from '../../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS, localRef } from '../../hosts/local-engine-ports';
import { relatedContainerFrom } from '../../utils/platform-container.utils';
import { DockerImageRuntimeMetadataService } from './docker-image-runtime-metadata.service';
import type { DockerPlatformImagesPort } from '../../contracts/docker-platform-images.port';

@Injectable()
export class DockerPlatformImagesService implements DockerPlatformImagesPort {
  constructor(
    private readonly engine: DockerEngineService,
    @Inject(LOCAL_ENGINE_PORTS) private readonly ports: EnginePorts,
    private readonly metadata: DockerImageRuntimeMetadataService,
  ) {}

  async listPlatformImages(): Promise<PlatformImage[]> {
    const { images, managedImageIds } = await this.engine.readForPage(() =>
      this.loadInventory(),
    );
    return this.metadata.enrichPlatformImages(
      images.map((image) => this.withManagedStatus(image, managedImageIds)),
    );
  }

  private async loadInventory() {
    const [images, containers] = await fromLocalEngine(
      Promise.all([
        this.ports.images.list(LOCAL_ENGINE_HOST),
        this.ports.containers.list(LOCAL_ENGINE_HOST),
      ]),
    );
    const managedImageIds = new Set(
      containers
        .filter((container) => container.managed)
        .map((container) => container.imageId),
    );
    return { images, containers, managedImageIds };
  }

  private withManagedStatus(image: EngineImage, managedImageIds: Set<string>) {
    return {
      ...image,
      managed: image.managed || managedImageIds.has(image.id),
    };
  }

  async getPlatformImageDetails(
    imageId: string,
  ): Promise<PlatformImageDetails> {
    const [{ image, inspect }, { images, containers, managedImageIds }] =
      await Promise.all([
        fromLocalEngine(this.ports.images.inspect(localRef(imageId))),
        this.loadInventory(),
      ]);
    const inventoryItem = images.find((item) => item.id === image.id);
    const listItem = await this.metadata.enrichPlatformImage(
      inventoryItem
        ? this.withManagedStatus(inventoryItem, managedImageIds)
        : image,
      imageId,
    );
    const relatedContainers = containers
      .filter(
        (container) =>
          container.imageId === listItem.id ||
          container.imageId === image.id ||
          listItem.repoTags.includes(container.image),
      )
      .map(relatedContainerFrom);

    return {
      image: listItem,
      inspect,
      relatedContainers,
    };
  }

  readRegistryDigest(reference: string, signal?: AbortSignal) {
    return fromLocalEngine(
      this.ports.images.registryDigest(LOCAL_ENGINE_HOST, reference, signal),
    );
  }

  async removePlatformImage(image: string, force = false) {
    try {
      await fromLocalEngine(
        this.ports.images.remove(localRef(image), { force }),
      );
    } catch (error) {
      this.throwImageRemovalError(error);
    }
    return { id: image, removed: true };
  }

  private throwImageRemovalError(error: unknown): never {
    if (error instanceof RequestRejectedError) throw error;
    const message = this.engine.errorMessage(error).toLowerCase();
    if (
      message.includes('is being used by') ||
      message.includes('image is referenced') ||
      message.includes('conflict')
    ) {
      throw new RequestRejectedError(
        'conflict',
        'This image is still used by containers or dependent image tags. Remove those containers first, or force remove the image.',
      );
    }

    if (
      isEngineUnavailable(error) ||
      this.engine.isTransientDockerTransportError(error) ||
      message.includes('connect') ||
      message.includes('socket') ||
      message.includes('daemon') ||
      message.includes('timeout')
    ) {
      throw new RequestRejectedError(
        'unavailable',
        'Docker is not reachable. Check the Docker service and try again.',
      );
    }

    throw new RequestRejectedError(
      'conflict',
      'Docker could not remove this image. Check whether it is still in use, then try again.',
    );
  }
}
