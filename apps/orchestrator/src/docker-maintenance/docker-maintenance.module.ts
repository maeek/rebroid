import { Module } from '@nestjs/common';
import { DockerMaintenanceContainersModule } from './containers/docker-maintenance-containers.module';
import { DockerMaintenanceHostsModule } from './hosts/docker-maintenance-hosts.module';
import { DockerMaintenanceImagesModule } from './images/docker-maintenance-images.module';
import { DockerMaintenanceNetworksModule } from './networks/docker-maintenance-networks.module';
import { DockerMaintenancePruneModule } from './prune/docker-maintenance-prune.module';
import { DockerMaintenanceVolumesModule } from './volumes/docker-maintenance-volumes.module';
import { DockerMaintenanceWorkflowsModule } from './workflows/docker-maintenance-workflows.module';

@Module({
  imports: [
    DockerMaintenanceContainersModule,
    DockerMaintenanceHostsModule,
    DockerMaintenanceImagesModule,
    DockerMaintenanceNetworksModule,
    DockerMaintenancePruneModule,
    DockerMaintenanceVolumesModule,
    DockerMaintenanceWorkflowsModule,
  ],
})
export class DockerMaintenanceModule {}
