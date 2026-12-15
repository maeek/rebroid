import { Inject, Injectable } from '@nestjs/common';
import {
  ANDROID_APPS_IMAGE_REFERENCES,
  type AndroidAppImageReference,
  type AndroidAppsImageReferencesPort,
} from '../../../android-apps/contracts/android-apps-image-references.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
  type UpdatePlatformImageRuntimeMetadataInput,
} from '../../../docker/contracts/docker-platform-images.port';
import type {
  PlatformImage,
  PlatformImageDetails,
} from '../../../docker/docker.types';
import { imageMatchesReference } from '../utils/image-reference-match';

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
  'image'
> {
  image: PlatformInventoryImage;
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
  ) {}

  async listImages(): Promise<PlatformInventoryImage[]> {
    const [images, references] = await Promise.all([
      this.images.listPlatformImages(),
      this.applications.listContainerImageReferences(),
    ]);
    return images.map((image) => withApplications(image, references));
  }

  async getImage(imageId: string): Promise<PlatformInventoryImageDetails> {
    return this.withDetailApplications(
      this.images.getPlatformImageDetails(imageId),
    );
  }

  updateRuntimeMetadata(
    imageRef: string,
    input: UpdatePlatformImageRuntimeMetadataInput,
  ): Promise<PlatformInventoryImageDetails> {
    return this.withDetailApplications(
      this.images.updateRuntimeMetadata(imageRef, input),
    );
  }

  private async withDetailApplications(
    read: Promise<PlatformImageDetails>,
  ): Promise<PlatformInventoryImageDetails> {
    const [details, references] = await Promise.all([
      read,
      this.applications.listContainerImageReferences(),
    ]);
    return { ...details, image: withApplications(details.image, references) };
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
