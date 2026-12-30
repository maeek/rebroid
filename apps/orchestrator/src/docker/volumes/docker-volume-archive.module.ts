import { Module } from '@nestjs/common';
import { DockerContainerLifecycleService } from '../containers/services/docker-container-lifecycle.service';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerResourcesModule } from '../resources/docker-resources.module';
import { DOCKER_VOLUME_ARCHIVE } from '../contracts/docker-volume-archive.port';
import { DockerHelperImageService } from './services/docker-helper-image.service';
import { DockerVolumeArchiveService } from './services/docker-volume-archive.service';

/** Volume archive helpers. Needs no database, so the offline restore can use it. */
@Module({
  imports: [DockerEngineModule, DockerResourcesModule],
  providers: [
    DockerContainerLifecycleService,
    DockerRebroidIdentityService,
    DockerHelperImageService,
    DockerVolumeArchiveService,
    {
      provide: DOCKER_VOLUME_ARCHIVE,
      useExisting: DockerVolumeArchiveService,
    },
  ],
  exports: [DockerHelperImageService, DOCKER_VOLUME_ARCHIVE],
})
export class DockerVolumeArchiveModule {}
