import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { SystemResourcesController } from './system-resources.controller';
import { SystemResourcesService } from './system-resources.service';

@Module({
  imports: [DockerModule, FeatureFlagsModule],
  controllers: [SystemResourcesController],
  providers: [SystemResourcesService],
})
export class SystemResourcesModule {}
