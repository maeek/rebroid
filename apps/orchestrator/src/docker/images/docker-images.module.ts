import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerInventoryModule } from '../inventory/docker-inventory.module';
import { ContainerImageRuntimeMetadata } from './entities/container-image-runtime-metadata.entity';
import { DockerImageRuntimeMetadataService } from './services/docker-image-runtime-metadata.service';
import { DockerImageRuntimeModule } from './docker-image-runtime.module';
import { DockerPlatformImagesService } from './services/docker-platform-images.service';
import { DOCKER_IMAGE_RUNTIME_METADATA } from '../contracts/docker-image-runtime-metadata.port';
import { DOCKER_PLATFORM_IMAGES } from '../contracts/docker-platform-images.port';

@Module({
  imports: [
    DockerEngineModule,
    DockerInventoryModule,
    DockerImageRuntimeModule,
    TypeOrmModule.forFeature([ContainerImageRuntimeMetadata]),
  ],
  providers: [
    DockerImageRuntimeMetadataService,
    DockerPlatformImagesService,
    {
      provide: DOCKER_IMAGE_RUNTIME_METADATA,
      useExisting: DockerImageRuntimeMetadataService,
    },
    {
      provide: DOCKER_PLATFORM_IMAGES,
      useExisting: DockerPlatformImagesService,
    },
  ],
  exports: [
    DockerImageRuntimeModule,
    DockerImageRuntimeMetadataService,
    DockerPlatformImagesService,
    DOCKER_IMAGE_RUNTIME_METADATA,
    DOCKER_PLATFORM_IMAGES,
  ],
})
export class DockerImagesModule {}
