import { Injectable } from '@nestjs/common';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { inventoryVolumesFromSummary } from '../../utils/platform-volume.utils';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';
import type { DockerPlatformVolumesPort } from '../../contracts/docker-platform-volumes.port';
import type { PlatformVolume, PlatformVolumeDetails } from '../../docker.types';

@Injectable()
export class DockerPlatformVolumesService implements DockerPlatformVolumesPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly inventory: DockerInventoryService,
    private readonly sizes: DockerVolumeSizeCacheService,
  ) {}

  async listPlatformVolumes(): Promise<PlatformVolume[]> {
    const volumes = await this.inventory.listVolumes();
    const sizes = await this.sizes.getCachedVolumeSizes(
      volumes.map(({ name }) => name),
    );
    return volumes.map((volume, index) => ({
      ...volume,
      orphaned: false,
      size: sizes[index],
    }));
  }

  async getPlatformVolumeDetails(
    volumeName: string,
  ): Promise<PlatformVolumeDetails> {
    const [inspect, mounting, containers] = await Promise.all([
      this.engine
        .read(
          (signal) =>
            this.engine.docker.getVolume(volumeName).inspect({
              abortSignal: signal,
            }),
          `Inspect platform volume ${volumeName}`,
        )
        .catch((error: unknown) => {
          if (!this.engine.isDockerNotFound(error)) throw error;
          throw new RequestRejectedError(
            'not_found',
            'This volume no longer exists.',
          );
        }),
      this.engine.read(
        (signal) =>
          this.engine.docker.listContainers({
            all: true,
            abortSignal: signal,
            filters: { volume: [volumeName] },
          }),
        `List containers mounting volume ${volumeName}`,
      ),
      this.inventory.listContainers(),
    ]);
    const [volume] = inventoryVolumesFromSummary([inspect], mounting);
    const [size] = await this.sizes.getCachedVolumeSizes([volume.name]);
    const mountedBy = new Set(volume.containers.map(({ id }) => id));
    return {
      volume: { ...volume, orphaned: false, size },
      inspect,
      relatedContainers: containers.filter(({ id }) => mountedBy.has(id)),
    };
  }

  async removePlatformVolume(volumeName: string) {
    if (!(await this.sizes.forgetVolume(volumeName))) {
      throw new RequestRejectedError(
        'conflict',
        'This volume is being measured. Stop the measurement on the Volumes page or wait for it, then remove the volume.',
      );
    }
    try {
      await this.engine.mutate(
        async () => {
          // A backup or restore helper keeps the volume in use until it exits.
          await this.engine.volumeHolds.released(volumeName);
          await this.engine.docker.getVolume(volumeName).remove();
        },
        `Remove volume ${volumeName}`,
        { resources: [dockerResource.volume(volumeName)] },
      );
    } catch (error) {
      this.throwRemovalError(error);
    }
    return { id: volumeName, removed: true as const };
  }

  private throwRemovalError(error: unknown): never {
    if (this.engine.isDockerNotFound(error)) {
      throw new RequestRejectedError(
        'not_found',
        'This volume no longer exists.',
      );
    }
    if (
      this.engine.isDockerConflict(error) ||
      /in use/i.test(this.engine.errorMessage(error))
    ) {
      throw new RequestRejectedError(
        'conflict',
        'A container still uses this volume. Remove the containers that mount it first.',
      );
    }
    throw error;
  }
}
