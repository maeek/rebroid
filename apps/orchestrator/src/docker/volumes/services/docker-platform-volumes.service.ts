import { Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../../common/error-message';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { relatedContainerFrom } from '../../utils/platform-container.utils';
import { inventoryVolumesFromSummary } from '../../utils/platform-volume.utils';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';
import type { DockerPlatformVolumesPort } from '../../contracts/docker-platform-volumes.port';
import type { PlatformVolume, PlatformVolumeDetails } from '../../docker.types';

@Injectable()
export class DockerPlatformVolumesService implements DockerPlatformVolumesPort {
  private readonly logger = new Logger(DockerPlatformVolumesService.name);

  constructor(
    private readonly engine: DockerEngineService,
    private readonly inventory: DockerInventoryService,
    private readonly sizes: DockerVolumeSizeCacheService,
  ) {}

  async listPlatformVolumes(): Promise<PlatformVolume[]> {
    const volumes = await this.engine.readForPage(() =>
      this.inventory.listVolumes(),
    );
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
      relatedContainers: containers
        .filter(({ id }) => mountedBy.has(id))
        .map(relatedContainerFrom),
    };
  }

  belongsToOtherInstallation(
    volume: Pick<PlatformVolume, 'managed' | 'labels'>,
  ) {
    return (
      volume.managed &&
      volume.labels['com.rebroid.resource-prefix'] !==
        this.engine.resourcePrefix
    );
  }

  /**
   * Refuses a volume that waits for or is in a size measurement. The check
   * runs under the volume's lock, which a size helper takes before it mounts
   * the volume, so no new helper can start between the check and the removal.
   * The cached size is dropped only once Docker no longer has the volume.
   */
  async removePlatformVolume(volumeName: string) {
    try {
      await this.engine.mutate(
        async () => {
          if (this.sizes.isMeasuring(volumeName)) {
            throw new RequestRejectedError(
              'conflict',
              'This volume is being measured. Stop the measurement on the Volumes page or wait for it, then remove the volume.',
            );
          }
          // A backup, restore or stopped size helper keeps the volume in use until it exits.
          await this.engine.volumeHolds.released(volumeName);
          try {
            await this.engine.docker.getVolume(volumeName).remove();
          } catch (error) {
            if (this.engine.isDockerNotFound(error))
              await this.forget(volumeName);
            throw error;
          }
          await this.forget(volumeName);
        },
        `Remove volume ${volumeName}`,
        { resources: [dockerResource.volume(volumeName)] },
      );
    } catch (error) {
      this.throwRemovalError(error);
    }
    return { id: volumeName, removed: true as const };
  }

  /** The volume is gone either way; a stale size is dropped by the next full measurement. */
  private async forget(volumeName: string) {
    try {
      await this.sizes.forgetVolume(volumeName);
    } catch (error) {
      this.logger.warn(
        `Could not forget the size of removed volume ${volumeName}: ${getErrorMessage(error)}`,
      );
    }
  }

  private throwRemovalError(error: unknown): never {
    if (error instanceof RequestRejectedError) throw error;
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
