import { Inject, Injectable } from '@nestjs/common';
import {
  ANDROID_APPS_IMAGE_REFERENCES,
  type AndroidAppImageReference,
  type AndroidAppsImageReferencesPort,
} from '../../../android-apps/contracts/android-apps-image-references.port';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../../docker/contracts/docker-container-access.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import type {
  PlatformImage,
  PlatformImageDetails,
  RelatedContainer,
} from '../../../docker/docker.types';
import { imageMatchesReference } from '../../../docker/contracts/image-reference-match';

/** A device whose configuration runs the image, with or without a container. */
interface PlatformImageApplication {
  id: string;
  name: string;
}

export interface PlatformInventoryImage extends PlatformImage {
  applications: PlatformImageApplication[];
}

export interface PlatformInventoryImageDetails extends Omit<
  PlatformImageDetails,
  'image' | 'relatedContainers'
> {
  image: PlatformInventoryImage;
  relatedContainers: (RelatedContainer & { ownService: boolean })[];
}

/**
 * Docker images with the devices configured to run them. A device keeps its
 * image after its container is removed and creates the container from it on
 * the next start, so those images are in use even without a container.
 */
@Injectable()
export class DockerMaintenanceImageQueryService {
  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    @Inject(ANDROID_APPS_IMAGE_REFERENCES)
    private readonly applications: AndroidAppsImageReferencesPort,
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
  ) {}

  async listImages(): Promise<PlatformInventoryImage[]> {
    const [images, references] = await Promise.all([
      this.images.listPlatformImages(),
      this.applications.listContainerImageReferences(),
    ]);
    return images.map((image) => withApplications(image, references));
  }

  async getImage(imageId: string): Promise<PlatformInventoryImageDetails> {
    const [details, references] = await Promise.all([
      this.images.getPlatformImageDetails(imageId),
      this.applications.listContainerImageReferences(),
    ]);
    return {
      ...details,
      image: withApplications(details.image, references),
      relatedContainers: await this.access.markOwnServices(
        details.relatedContainers,
      ),
    };
  }
}

/** An image a device runs belongs to Rebroid even when no managed container uses it right now. */
const withApplications = (
  image: PlatformImage,
  references: readonly AndroidAppImageReference[],
): PlatformInventoryImage => {
  const applications = references
    .filter((reference) =>
      imageMatchesReference(image, reference.containerImage),
    )
    .map(({ id, name }) => ({ id, name }));
  return {
    ...image,
    managed: image.managed || applications.length > 0,
    applications,
  };
};
