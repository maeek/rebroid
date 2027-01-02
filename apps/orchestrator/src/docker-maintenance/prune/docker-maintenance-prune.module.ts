import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { DockerCleanUpController } from './controllers/docker-clean-up.controller';
import { DockerCleanUpRunService } from './services/docker-clean-up-run.service';
import { DockerMaintenancePruneScheduledTaskActions } from './services/docker-maintenance-prune-scheduled-task-actions';
import { HostEnginesModule } from '../hosts/host-engines.module';
import { JobLogModule } from '../../job-log/job-log.module';

@Module({
  imports: [
    JobLogModule,
    DockerModule,
    FeatureFlagsModule,
    HostEnginesModule,
    ScheduledTaskActionsModule,
  ],
  controllers: [DockerCleanUpController],
  providers: [
    DockerCleanUpRunService,
    DockerMaintenancePruneScheduledTaskActions,
  ],
})
export class DockerMaintenancePruneModule {}
