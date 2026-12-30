import { Global, Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { AndroidAppsPersistenceModule } from '../../android-apps/persistence/android-apps-persistence.module';
import { ManagedRuntimesModule } from '../../docker/contracts/managed-runtimes.module';
import { DockerModule } from '../../docker/docker.module';
import { DockerMaintenanceContainerQueryService } from '../containers/services/docker-maintenance-container-query.service';
import { DockerMaintenanceImageQueryService } from '../images/services/docker-maintenance-image-query.service';
import { DockerMaintenanceVolumeQueryService } from '../volumes/services/docker-maintenance-volume-query.service';
import { DockerHostResourcesService } from './docker-host-resources.service';
import { DockerHostsController } from './docker-hosts.controller';
import { OwnDockerHostService } from './own-docker-host.service';

/** Global so the controller of every kind of resource can answer for any host. */
@Global()
@Module({
  imports: [
    AndroidAppsModule,
    AndroidAppsPersistenceModule,
    DockerModule,
    ManagedRuntimesModule,
  ],
  controllers: [DockerHostsController],
  providers: [
    DockerHostResourcesService,
    DockerMaintenanceContainerQueryService,
    DockerMaintenanceImageQueryService,
    DockerMaintenanceVolumeQueryService,
    OwnDockerHostService,
  ],
  exports: [DockerHostResourcesService],
})
export class DockerMaintenanceHostsModule {}
