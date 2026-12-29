import { Module } from '@nestjs/common';
import { AndroidAppsPersistenceModule } from '../../android-apps/persistence/android-apps-persistence.module';
import { DockerModule } from '../../docker/docker.module';
import { ImageRegistryModule } from '../registry/image-registry.module';
import { DockerMaintenanceImagesController } from './controllers/docker-maintenance-images.controller';
import { DockerImageUpdateService } from './services/docker-image-update.service';
import { DockerMaintenanceImageQueryService } from './services/docker-maintenance-image-query.service';

@Module({
  imports: [DockerModule, AndroidAppsPersistenceModule, ImageRegistryModule],
  controllers: [DockerMaintenanceImagesController],
  providers: [DockerImageUpdateService, DockerMaintenanceImageQueryService],
})
export class DockerMaintenanceImagesModule {}
