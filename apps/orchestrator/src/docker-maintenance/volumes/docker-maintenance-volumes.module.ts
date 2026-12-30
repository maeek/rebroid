import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { DockerMaintenanceVolumesController } from './controllers/docker-maintenance-volumes.controller';
import { DockerMaintenanceVolumesScheduledTaskActions } from './services/docker-maintenance-volumes-scheduled-task-actions';

@Module({
  imports: [DockerModule, ScheduledTaskActionsModule],
  controllers: [DockerMaintenanceVolumesController],
  providers: [DockerMaintenanceVolumesScheduledTaskActions],
})
export class DockerMaintenanceVolumesModule {}
