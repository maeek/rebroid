import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import { DOCKER_STORAGE } from '../contracts/docker-storage.port';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { LocalEnginePortsModule } from '../hosts/local-engine-ports';
import { DockerVolumesModule } from '../volumes/docker-volumes.module';
import { DockerStorageService } from './docker-storage.service';

@Module({
  imports: [
    DockerContainersModule,
    DockerEngineModule,
    DockerVolumesModule,
    LocalEnginePortsModule,
  ],
  providers: [
    DockerRebroidIdentityService,
    DockerStorageService,
    { provide: DOCKER_STORAGE, useExisting: DockerStorageService },
  ],
  exports: [DOCKER_STORAGE],
})
export class DockerStorageModule {}
