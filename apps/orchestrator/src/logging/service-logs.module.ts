import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { ServiceLogsController } from './controllers/service-logs.controller';
import { ServiceLogsService } from './services/service-logs.service';

/** The log browser. Separate from LoggingModule, which the Docker modules import for log levels. */
@Module({
  imports: [DockerModule, FeatureFlagsModule],
  controllers: [ServiceLogsController],
  providers: [ServiceLogsService],
})
export class ServiceLogsModule {}
