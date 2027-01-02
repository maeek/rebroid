import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import {
  DOCKER_CLEAN_UP_SETTINGS,
  type DockerCleanUpSettingsPort,
} from '../../contracts/docker-clean-up-settings.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../contracts/docker-hosts.port';
import type {
  DockerCleanUpHostsPort,
  DockerPlatformPrunePort,
} from '../../contracts/docker-platform-prune.port';
import { AgentDockerCleanUp } from './agent-docker-clean-up';
import { DockerPlatformPruneService } from './docker-platform-prune.service';

@Injectable()
export class DockerCleanUpHostsService implements DockerCleanUpHostsPort {
  constructor(
    private readonly own: DockerPlatformPruneService,
    private readonly config: ConfigService,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(DOCKER_CLEAN_UP_SETTINGS)
    private readonly settings: DockerCleanUpSettingsPort,
  ) {}

  of(hostId: string): DockerPlatformPrunePort {
    return hostId === LOCAL_ENGINE_HOST
      ? this.own
      : new AgentDockerCleanUp(hostId, this.hosts, this.config, this.settings);
  }
}
