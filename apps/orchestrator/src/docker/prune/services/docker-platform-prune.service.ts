import { Injectable } from '@nestjs/common';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import type { DockerPlatformPrunePort } from '../../contracts/docker-platform-prune.port';

@Injectable()
export class DockerPlatformPruneService implements DockerPlatformPrunePort {
  constructor(private readonly engine: DockerEngineService) {}

  async pruneAll() {
    return {
      containers: await this.pruneContainers(),
      networks: await this.pruneNetworks(),
      images: await this.pruneImages(true),
      volumes: await this.pruneVolumes(),
    };
  }

  async pruneImages(danglingOnly = true) {
    return this.engine.mutate(
      () =>
        this.engine.docker.pruneImages({
          dangling: danglingOnly ? ['true'] : ['false'],
        }),
      'Prune Docker images',
    );
  }

  async pruneContainers() {
    return this.engine.mutate(
      () => this.engine.docker.pruneContainers(),
      'Prune Docker containers',
    );
  }

  async pruneNetworks() {
    return this.engine.mutate(
      () => this.engine.docker.pruneNetworks(),
      'Prune Docker networks',
    );
  }

  async pruneVolumes() {
    return this.engine.mutate(
      () => this.engine.docker.pruneVolumes(),
      'Prune Docker volumes',
    );
  }
}
