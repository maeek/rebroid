import { Injectable } from '@nestjs/common';
import type { WorkspaceRegistryFile } from '@rebroid/core/contracts/workspace-registries';
import {
  type StoredWorkspaceRegistry,
  WorkspaceRegistriesRepository,
} from '../persistence/workspace-registries.repository';
import { bareImageId, registryIdOf, registryImageId } from './image-ids';
import {
  startImageOf,
  type StartImage,
  type WorkspaceImage,
  workspaceImages,
} from './workspace-images';

/** An image that a template can be made of, from this release or an added registry. */
export interface OfferedImage extends Pick<
  WorkspaceImage,
  'defaults' | 'name'
> {
  id: string;
  /** Of a registry, it can be one that this release does not know. */
  category: string;
  /** Empty for the images of this release, which the console describes. */
  description: string;
  /** The name of the added registry, or null for this release. */
  registry: string | null;
  /** Empty when the registry names a tag alone. */
  digest: string;
  pinnedOn: string | null;
  /** Null when only the image itself tells it, which the start then asks. */
  selkiesVersion: string | null;
  downloadMb: number | null;
  start: StartImage;
}

const ofRelease = (image: WorkspaceImage): OfferedImage => ({
  ...image,
  description: '',
  registry: null,
  start: startImageOf(image),
});

/** It gets no right of its own, whatever the file says. */
const ofRegistry = (
  { id: registryId, file }: StoredWorkspaceRegistry,
  image: WorkspaceRegistryFile['images'][number],
): OfferedImage => ({
  id: registryImageId(registryId, image.id),
  name: image.name,
  category: image.category,
  description: image.description,
  registry: file.name,
  digest: /@(sha256:[a-f0-9]{64})$/.exec(image.image)?.[1] ?? '',
  pinnedOn: null,
  selkiesVersion: null,
  downloadMb: image.downloadMb,
  defaults: { memoryMb: image.memoryMb, cpus: image.cpus },
  start: {
    reference: image.image,
    argumentsVariable: image.argumentsVariable,
  },
});

const releaseImages = workspaceImages.map(ofRelease);

/** Every image that this deployment offers: those of the release, then those of the added registries. */
@Injectable()
export class OfferedImages {
  constructor(private readonly registries: WorkspaceRegistriesRepository) {}

  list(): OfferedImage[] {
    return [
      ...releaseImages,
      ...this.registries
        .list()
        .flatMap((registry) =>
          registry.file.images.map((image) => ofRegistry(registry, image)),
        ),
    ];
  }

  find(id: string): OfferedImage | undefined {
    const registryId = registryIdOf(id);
    if (registryId === null)
      return releaseImages.find((image) => image.id === id);
    const registry = this.registries.find(registryId);
    const image = registry?.file.images.find(
      (candidate) => candidate.id === bareImageId(id),
    );
    return registry && image && ofRegistry(registry, image);
  }
}
