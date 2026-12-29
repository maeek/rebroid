import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { HostMetricsModule } from '../../host-metrics/host-metrics.module';
import { ContainerMetricsController } from './container-metrics.controller';
import { ContainerMetricsService } from './container-metrics.service';

@Module({
  imports: [DockerModule, FeatureFlagsModule, HostMetricsModule],
  controllers: [ContainerMetricsController],
  providers: [ContainerMetricsService],
  exports: [ContainerMetricsService],
})
export class DockerMaintenanceMetricsModule {}
