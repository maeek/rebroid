import { Module } from '@nestjs/common';
import { ManagedRuntimesModule } from '../../docker/contracts/managed-runtimes.module';
import { DockerModule } from '../../docker/docker.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { DockerMaintenanceVolumesController } from './controllers/docker-maintenance-volumes.controller';
import { DockerMaintenanceVolumesScheduledTaskActions } from './services/docker-maintenance-volumes-scheduled-task-actions';
import { DockerMaintenanceVolumeQueryService } from './services/docker-maintenance-volume-query.service';

@Module({
  imports: [DockerModule, ManagedRuntimesModule, ScheduledTaskActionsModule],
  controllers: [DockerMaintenanceVolumesController],
  providers: [
    DockerMaintenanceVolumeQueryService,
    DockerMaintenanceVolumesScheduledTaskActions,
  ],
})
export class DockerMaintenanceVolumesModule {}
