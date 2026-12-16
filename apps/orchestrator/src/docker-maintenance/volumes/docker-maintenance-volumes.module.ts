import { Module } from '@nestjs/common';
import { AndroidAppsPersistenceModule } from '../../android-apps/persistence/android-apps-persistence.module';
import { DockerModule } from '../../docker/docker.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { DockerMaintenanceVolumesController } from './controllers/docker-maintenance-volumes.controller';
import { DockerMaintenanceVolumesScheduledTaskActions } from './services/docker-maintenance-volumes-scheduled-task-actions';
import { DockerMaintenanceVolumeQueryService } from './services/docker-maintenance-volume-query.service';

@Module({
  imports: [
    DockerModule,
    AndroidAppsPersistenceModule,
    ScheduledTaskActionsModule,
  ],
  controllers: [DockerMaintenanceVolumesController],
  providers: [
    DockerMaintenanceVolumeQueryService,
    DockerMaintenanceVolumesScheduledTaskActions,
  ],
})
export class DockerMaintenanceVolumesModule {}
