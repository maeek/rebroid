import { Injectable } from '@nestjs/common';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';
import type { DockerPlatformVolumesPort } from '../../contracts/docker-platform-volumes.port';
import type { PlatformVolume } from '../../docker.types';

@Injectable()
export class DockerPlatformVolumesService implements DockerPlatformVolumesPort {
  constructor(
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
}
