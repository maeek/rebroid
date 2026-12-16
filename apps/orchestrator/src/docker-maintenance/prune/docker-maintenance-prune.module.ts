import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { DockerMaintenancePruneController } from './controllers/docker-maintenance-prune.controller';
import { DockerMaintenancePruneScheduledTaskActions } from './services/docker-maintenance-prune-scheduled-task-actions';

@Module({
  imports: [DockerModule, ScheduledTaskActionsModule],
  controllers: [DockerMaintenancePruneController],
  providers: [DockerMaintenancePruneScheduledTaskActions],
})
export class DockerMaintenancePruneModule {}
