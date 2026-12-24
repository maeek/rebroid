import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { LocalEnginePortsModule } from '../hosts/local-engine-ports';
import { DockerInventoryModule } from '../inventory/docker-inventory.module';
import { DockerResourcesModule } from '../resources/docker-resources.module';
import { DockerVolumeArchiveModule } from './docker-volume-archive.module';
import { DockerVolumeSize } from './entities/docker-volume-size.entity';
import { DockerPlatformVolumesService } from './services/docker-platform-volumes.service';
import { DockerVolumeSizeCacheService } from './services/docker-volume-size-cache.service';
import { DockerVolumeSizeMeasurementService } from './services/docker-volume-size-measurement.service';
import { DOCKER_PLATFORM_VOLUMES } from '../contracts/docker-platform-volumes.port';
import { DOCKER_VOLUME_SIZES } from '../contracts/docker-volume-sizes.port';

@Module({
  imports: [
    DockerEngineModule,
    DockerInventoryModule,
    DockerResourcesModule,
    DockerVolumeArchiveModule,
    LocalEnginePortsModule,
    TypeOrmModule.forFeature([DockerVolumeSize]),
  ],
  providers: [
    DockerVolumeSizeMeasurementService,
    DockerVolumeSizeCacheService,
    DockerPlatformVolumesService,
    { provide: DOCKER_VOLUME_SIZES, useExisting: DockerVolumeSizeCacheService },
    {
      provide: DOCKER_PLATFORM_VOLUMES,
      useExisting: DockerPlatformVolumesService,
    },
  ],
  exports: [
    DOCKER_VOLUME_SIZES,
    DOCKER_PLATFORM_VOLUMES,
    DockerVolumeArchiveModule,
  ],
})
export class DockerVolumesModule {}
