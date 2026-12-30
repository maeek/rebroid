import { Module } from '@nestjs/common';
import { AlertSourcesModule } from '../../alerts/alert-sources.module';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { HostEnginesModule } from '../hosts/host-engines.module';
import { ContainerAlertsSource } from './container-alerts.source';

@Module({
  imports: [
    AlertSourcesModule,
    DockerModule,
    FeatureFlagsModule,
    HostEnginesModule,
  ],
  providers: [ContainerAlertsSource],
})
export class ContainerAlertsModule {}
