import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  DockerCleanUpRun,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';
import { getErrorMessage } from '../../../common/error-message';
import { publicFailureMessage } from '../../../common/errors/public-failure-message';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  DOCKER_PLATFORM_PRUNE,
  type DockerPlatformPrunePort,
} from '../../../docker/contracts/docker-platform-prune.port';

import {
  JOB_LOG,
  type JobLogPort,
} from '../../../job-log/contracts/job-log.port';
import { cleanUpReport, reportBuildCache } from './clean-up-report';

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
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  current(): DockerCleanUpRun {
    return this.last;
  }

  start(choice: RunDockerCleanUp, startedByUserId?: string): DockerCleanUpRun {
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
    void this.run(choice, startedByUserId);
    return this.last;
  }

  private async run(choice: RunDockerCleanUp, startedByUserId?: string) {
    const job = this.jobs.start({ kind: 'docker_clean_up', startedByUserId });
    const { item } = cleanUpReport(job, this.last.chosen);
    let state: DockerCleanUpRun['state'] = 'finished';
    try {
      const { buildCacheBytes } = await this.prune.pruneAll(choice, {
        item,
        removed: (removed) => {
          this.last = { ...this.last, removed };
        },
      });
      reportBuildCache(job, buildCacheBytes);
      job.succeed();
    } catch (error) {
      state = 'failed';
      job.fail(publicFailureMessage(error));
      this.logger.warn(
        `The Docker clean-up did not finish: ${getErrorMessage(error)}`,
      );
    }
    this.last = { ...this.last, state, finishedAt: new Date().toISOString() };
  }
}
