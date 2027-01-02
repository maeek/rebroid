import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { HostAgentsModule } from '../../host-agents/host-agents.module';
import { DOCKER_ENGINE_SECURITY } from '../contracts/docker-engine-security.port';
import { DOCKER_HOSTS } from '../contracts/docker-hosts.port';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerEngineSecurityService } from './docker-engine-security.service';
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
    DockerEngineSecurityService,
    DockerHostsService,
    DockerFeatureSupportService,
    { provide: DOCKER_HOSTS, useExisting: DockerHostsService },
    {
      provide: DOCKER_ENGINE_SECURITY,
      useExisting: DockerEngineSecurityService,
    },
  ],
  exports: [DOCKER_ENGINE_SECURITY, DOCKER_HOSTS],
})
export class DockerHostsModule {}
