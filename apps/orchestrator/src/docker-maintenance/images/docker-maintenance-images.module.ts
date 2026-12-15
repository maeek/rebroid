import { Module } from '@nestjs/common';
import { AndroidAppsPersistenceModule } from '../../android-apps/persistence/android-apps-persistence.module';
import { DockerModule } from '../../docker/docker.module';
import { DockerMaintenanceImagesController } from './controllers/docker-maintenance-images.controller';
import { DockerMaintenanceImageQueryService } from './services/docker-maintenance-image-query.service';

@Module({
  imports: [DockerModule, AndroidAppsPersistenceModule],
  controllers: [DockerMaintenanceImagesController],
  providers: [DockerMaintenanceImageQueryService],
})
export class DockerMaintenanceImagesModule {}
