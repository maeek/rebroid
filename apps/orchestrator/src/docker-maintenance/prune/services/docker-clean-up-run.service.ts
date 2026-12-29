import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  DockerCleanUpRun,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';
import { getErrorMessage } from '../../../common/error-message';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  DOCKER_PLATFORM_PRUNE,
  type DockerPlatformPrunePort,
} from '../../../docker/contracts/docker-platform-prune.port';

/** Runs what a person confirmed in the background, because many images take longer than a request may. */
@Injectable()
export class DockerCleanUpRunService {
  private readonly logger = new Logger(DockerCleanUpRunService.name);
  private last: DockerCleanUpRun = {
    state: 'idle',
    chosen: 0,
    removed: {
      containers: 0,
      networks: 0,
      images: 0,
      volumes: 0,
      buildCacheBytes: null,
    },
    finishedAt: null,
  };

  constructor(
    @Inject(DOCKER_PLATFORM_PRUNE)
    private readonly prune: DockerPlatformPrunePort,
  ) {}

  current(): DockerCleanUpRun {
    return this.last;
  }

  start(choice: RunDockerCleanUp): DockerCleanUpRun {
    if (this.last.state === 'running')
      throw new RequestRejectedError(
        'conflict',
        'A clean-up is running. Wait until it ends.',
      );
    const { containers, networks, images, volumes, buildCache } = choice;
    this.last = {
      state: 'running',
      chosen:
        containers.length +
        networks.length +
        images.length +
        volumes.length +
        Number(buildCache),
      removed: {
        containers: 0,
        networks: 0,
        images: 0,
        volumes: 0,
        buildCacheBytes: null,
      },
      finishedAt: null,
    };
    void this.run(choice);
    return this.last;
  }

  private async run(choice: RunDockerCleanUp) {
    let state: DockerCleanUpRun['state'] = 'finished';
    try {
      await this.prune.pruneAll(choice, (removed) => {
        this.last = { ...this.last, removed };
      });
    } catch (error) {
      state = 'failed';
      this.logger.warn(
        `The Docker clean-up did not finish: ${getErrorMessage(error)}`,
      );
    }
    this.last = { ...this.last, state, finishedAt: new Date().toISOString() };
  }
}
