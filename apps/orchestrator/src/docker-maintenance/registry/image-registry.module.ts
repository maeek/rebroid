import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { ImageRegistryService } from './image-registry.service';

@Module({
  imports: [DockerModule],
  providers: [ImageRegistryService],
  exports: [ImageRegistryService],
})
export class ImageRegistryModule {}
