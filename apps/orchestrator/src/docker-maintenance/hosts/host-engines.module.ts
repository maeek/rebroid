import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { HostEnginesService } from './host-engines.service';

@Module({
  imports: [DockerModule],
  providers: [HostEnginesService],
  exports: [HostEnginesService],
})
export class HostEnginesModule {}
