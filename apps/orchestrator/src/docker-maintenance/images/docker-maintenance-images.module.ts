import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { HostEnginesModule } from '../hosts/host-engines.module';
import { ImageRegistryModule } from '../registry/image-registry.module';
import { DockerMaintenanceImagesController } from './controllers/docker-maintenance-images.controller';
import { ImageUpdatesScheduledTaskAction } from './services/image-updates-scheduled-task-action';
import { DockerImageUpdateService } from './services/docker-image-update.service';
import { JobLogModule } from '../../job-log/job-log.module';

@Module({
  imports: [
    JobLogModule,
    DockerModule,
    HostEnginesModule,
    ImageRegistryModule,
    ScheduledTaskActionsModule,
  ],
  controllers: [DockerMaintenanceImagesController],
  providers: [DockerImageUpdateService, ImageUpdatesScheduledTaskAction],
})
export class DockerMaintenanceImagesModule {}
