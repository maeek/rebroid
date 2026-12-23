import { Injectable } from '@nestjs/common';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { PlatformImage, PlatformImageDetails } from '../../docker.types';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { relatedContainerFrom } from '../../utils/platform-container.utils';
import { platformImageFromInspect } from '../../utils/platform-image.utils';
import { DockerImageRuntimeService } from './docker-image-runtime.service';
import { DockerImageRuntimeMetadataService } from './docker-image-runtime-metadata.service';
import type { DockerPlatformImagesPort } from '../../contracts/docker-platform-images.port';

@Injectable()
export class DockerPlatformImagesService implements DockerPlatformImagesPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly images: DockerImageRuntimeService,
    private readonly metadata: DockerImageRuntimeMetadataService,
    private readonly inventory: DockerInventoryService,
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
    const [images, containers] = await Promise.all([
      this.inventory.listImages(),
      this.inventory.listContainers(),
    ]);
    const managedImageIds = new Set(
      containers
        .filter((container) => container.managed)
        .map((container) => container.imageId),
    );
    return { images, containers, managedImageIds };
  }

  private withManagedStatus(
    image: PlatformImage,
    managedImageIds: Set<string>,
  ) {
    return {
      ...image,
      managed: image.managed || managedImageIds.has(image.id),
    };
  }

  async getPlatformImageDetails(
    imageId: string,
  ): Promise<PlatformImageDetails> {
    const image = this.engine.docker.getImage(imageId);
    const [inspect, { images, containers, managedImageIds }] =
      await Promise.all([
        this.engine.read(
          () => image.inspect(),
          `Inspect platform image ${imageId}`,
        ),
        this.loadInventory(),
      ]);
    const inventoryItem = images.find((item) => item.id === inspect.Id);
    const listItem = await this.metadata.enrichPlatformImage(
      inventoryItem
        ? this.withManagedStatus(inventoryItem, managedImageIds)
        : platformImageFromInspect(inspect),
      imageId,
    );
    const relatedContainers = containers
      .filter(
        (container) =>
          container.imageId === listItem.id ||
          container.imageId === inspect.Id ||
          listItem.repoTags.includes(container.image),
      )
      .map(relatedContainerFrom);

    return {
      image: listItem,
      inspect,
      relatedContainers,
    };
  }

  async removePlatformImage(image: string, force = false) {
    try {
      await this.images.removeImage(image, force);
    } catch (error) {
      this.throwImageRemovalError(error);
    }
    return { id: image, removed: true };
  }

  private throwImageRemovalError(error: unknown): never {
    const message = this.engine.errorMessage(error).toLowerCase();
    if (this.engine.isDockerNotFound(error)) {
      throw new RequestRejectedError(
        'not_found',
        'This image no longer exists.',
      );
    }

    if (
      this.engine.isDockerConflict(error) ||
      this.engine.isDockerForbidden(error) ||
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
