import { Module } from '@nestjs/common';
import { ContainerAlertsModule } from './alerts/container-alerts.module';
import { AutomaticUpdatesModule } from './automatic-updates/automatic-updates.module';
import { DockerMaintenanceContainersModule } from './containers/docker-maintenance-containers.module';
import { DockerMaintenanceHostsModule } from './hosts/docker-maintenance-hosts.module';
import { DockerMaintenanceImagesModule } from './images/docker-maintenance-images.module';
import { DockerMaintenanceMetricsModule } from './metrics/docker-maintenance-metrics.module';
import { DockerMaintenanceNetworksModule } from './networks/docker-maintenance-networks.module';
import { DockerMaintenancePruneModule } from './prune/docker-maintenance-prune.module';
import { DockerMaintenanceVolumesModule } from './volumes/docker-maintenance-volumes.module';
import { DockerMaintenanceWorkflowsModule } from './workflows/docker-maintenance-workflows.module';

@Module({
  imports: [
    AutomaticUpdatesModule,
    ContainerAlertsModule,
    DockerMaintenanceContainersModule,
    DockerMaintenanceHostsModule,
    DockerMaintenanceImagesModule,
    DockerMaintenanceMetricsModule,
    DockerMaintenanceNetworksModule,
    DockerMaintenancePruneModule,
    DockerMaintenanceVolumesModule,
    DockerMaintenanceWorkflowsModule,
  ],
})
export class DockerMaintenanceModule {}
