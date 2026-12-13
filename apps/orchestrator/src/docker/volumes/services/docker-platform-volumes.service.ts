import { Injectable } from '@nestjs/common';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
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
      this.engine.read(
        (signal) =>
          this.engine.docker.getVolume(volumeName).inspect({
            abortSignal: signal,
          }),
        `Inspect platform volume ${volumeName}`,
      ),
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
}
