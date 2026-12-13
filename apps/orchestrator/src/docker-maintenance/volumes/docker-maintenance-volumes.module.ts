import { Module } from '@nestjs/common';
import { AndroidAppsPersistenceModule } from '../../android-apps/persistence/android-apps-persistence.module';
import { DockerModule } from '../../docker/docker.module';
import { DockerMaintenanceVolumesController } from './controllers/docker-maintenance-volumes.controller';
import { DockerMaintenanceVolumeQueryService } from './services/docker-maintenance-volume-query.service';

@Module({
  imports: [DockerModule, AndroidAppsPersistenceModule],
  controllers: [DockerMaintenanceVolumesController],
  providers: [DockerMaintenanceVolumeQueryService],
})
export class DockerMaintenanceVolumesModule {}
