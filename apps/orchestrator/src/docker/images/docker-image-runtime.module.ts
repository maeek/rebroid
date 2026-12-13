import { Module } from '@nestjs/common';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DOCKER_IMAGE_RUNTIME } from '../contracts/docker-image-runtime.port';
import { DockerImageRuntimeService } from './services/docker-image-runtime.service';

/** Image lookups, pulls and builds. Needs no database, so the offline restore can use it. */
@Module({
  imports: [DockerEngineModule],
  providers: [
    DockerImageRuntimeService,
    { provide: DOCKER_IMAGE_RUNTIME, useExisting: DockerImageRuntimeService },
  ],
  exports: [DockerImageRuntimeService, DOCKER_IMAGE_RUNTIME],
})
export class DockerImageRuntimeModule {}
