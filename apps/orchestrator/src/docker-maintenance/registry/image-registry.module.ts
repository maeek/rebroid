import { Module } from '@nestjs/common';
import { HostEnginesModule } from '../hosts/host-engines.module';
import { ImageRegistryService } from './image-registry.service';

@Module({
  imports: [HostEnginesModule],
  providers: [ImageRegistryService],
  exports: [ImageRegistryService],
})
export class ImageRegistryModule {}
