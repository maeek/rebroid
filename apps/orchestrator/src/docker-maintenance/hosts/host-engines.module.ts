import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { JobLogModule } from '../../job-log/job-log.module';
import { DockerHostTasksService } from './docker-host-tasks.service';
import { HostEnginesService } from './host-engines.service';

@Module({
  imports: [DockerModule, JobLogModule],
  providers: [HostEnginesService, DockerHostTasksService],
  exports: [HostEnginesService, DockerHostTasksService],
})
export class HostEnginesModule {}
