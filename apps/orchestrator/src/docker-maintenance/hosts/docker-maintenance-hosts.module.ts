import { Global, Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { DockerHostsController } from './docker-hosts.controller';
import { RemoteDockerCommandService } from './remote-docker-command.service';
import { RemoteDockerQueryService } from './remote-docker-query.service';

/** Global so the controller of every kind of resource can answer for other hosts. */
@Global()
@Module({
  imports: [DockerModule],
  controllers: [DockerHostsController],
  providers: [RemoteDockerQueryService, RemoteDockerCommandService],
  exports: [RemoteDockerQueryService, RemoteDockerCommandService],
})
export class DockerMaintenanceHostsModule {}
