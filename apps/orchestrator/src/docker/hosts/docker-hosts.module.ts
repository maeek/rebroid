import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { HostAgentsModule } from '../../host-agents/host-agents.module';
import { DOCKER_HOSTS } from '../contracts/docker-hosts.port';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerFeatureSupportService } from './docker-feature-support.service';
import { DockerHostsService } from './docker-hosts.service';
import { LocalEnginePortsModule } from './local-engine-ports';

/** Not for the offline restore, which has no hosts but its own. */
@Module({
  imports: [
    DockerEngineModule,
    FeatureFlagsModule,
    HostAgentsModule,
    LocalEnginePortsModule,
  ],
  providers: [
    DockerHostsService,
    DockerFeatureSupportService,
    { provide: DOCKER_HOSTS, useExisting: DockerHostsService },
  ],
  exports: [DOCKER_HOSTS],
})
export class DockerHostsModule {}
