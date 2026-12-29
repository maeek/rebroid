import type { PlatformImage, PlatformImageDetails } from '../docker.types';

export const DOCKER_PLATFORM_IMAGES = Symbol('DOCKER_PLATFORM_IMAGES');

export interface DockerPlatformImagesPort {
  listPlatformImages(): Promise<PlatformImage[]>;
  getPlatformImageDetails(imageId: string): Promise<PlatformImageDetails>;
  /** The digest a registry has for an image name now. */
  readRegistryDigest(reference: string, signal?: AbortSignal): Promise<string>;
  removePlatformImage(
    image: string,
    force?: boolean,
  ): Promise<{ id: string; removed: boolean }>;
}
