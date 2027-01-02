import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  DockerCleanUpRun,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';
import { getErrorMessage } from '../../../common/error-message';
import { publicFailureMessage } from '../../../common/errors/public-failure-message';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import {
  DOCKER_CLEAN_UP_HOSTS,
  type DockerCleanUpHostsPort,
} from '../../../docker/contracts/docker-platform-prune.port';
import {
  JOB_LOG,
  type JobLogPort,
} from '../../../job-log/contracts/job-log.port';
import { isLocalHost } from '../../hosts/docker-host-id';
import { dockerHostNameOf } from '../../hosts/docker-host-name';
import { cleanUpReport, reportBuildCache } from './clean-up-report';

const nothingRemoved: DockerCleanUpRun['removed'] = {
  containers: 0,
  networks: 0,
  images: 0,
  volumes: 0,
  buildCacheBytes: null,
};

const idle: DockerCleanUpRun = {
  state: 'idle',
  chosen: 0,
  removed: nothingRemoved,
  finishedAt: null,
};

/**
 * Runs what a person confirmed in the background, because many images take
 * longer than a request may. Each host has one at a time.
 */
@Injectable()
export class DockerCleanUpRunService {
  private readonly logger = new Logger(DockerCleanUpRunService.name);
  private readonly last = new Map<string, DockerCleanUpRun>();

  constructor(
    @Inject(DOCKER_CLEAN_UP_HOSTS)
    private readonly cleanUps: DockerCleanUpHostsPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  current(hostId: string): DockerCleanUpRun {
    return this.last.get(hostId) ?? idle;
  }

  start(
    hostId: string,
    choice: RunDockerCleanUp,
    startedByUserId?: string,
  ): DockerCleanUpRun {
    // Refuses a host that is unknown or away before anything is said to run.
    if (!isLocalHost(hostId)) this.hosts.remote(hostId);
    if (this.current(hostId).state === 'running')
      throw new RequestRejectedError(
        'conflict',
        'A clean-up is running. Wait until it ends.',
      );
    const { containers, networks, images, volumes, buildCache } = choice;
    const started: DockerCleanUpRun = {
      state: 'running',
      chosen:
        containers.length +
        networks.length +
        images.length +
        volumes.length +
        Number(buildCache),
      removed: nothingRemoved,
      finishedAt: null,
    };
    this.last.set(hostId, started);
    void this.run(hostId, choice, startedByUserId);
    return started;
  }

  private change(hostId: string, patch: Partial<DockerCleanUpRun>) {
    this.last.set(hostId, { ...this.current(hostId), ...patch });
  }

  private async run(
    hostId: string,
    choice: RunDockerCleanUp,
    startedByUserId?: string,
  ) {
    const name = await dockerHostNameOf(this.hosts, hostId).catch(() => hostId);
    const job = this.jobs.start({
      kind: 'docker_clean_up',
      host: { id: hostId, name },
      startedByUserId,
    });
    let state: DockerCleanUpRun['state'] = 'finished';
    try {
      const { buildCacheBytes } = await this.cleanUps
        .of(hostId)
        .pruneAll(choice, {
          ...cleanUpReport(job, this.current(hostId).chosen),
          removed: (removed) => this.change(hostId, { removed }),
        });
      reportBuildCache(job, buildCacheBytes);
      job.succeed();
    } catch (error) {
      state = 'failed';
      job.fail(publicFailureMessage(error));
      this.logger.warn(
        `The Docker clean-up of ${hostId} did not finish: ${getErrorMessage(error)}`,
      );
    }
    this.change(hostId, { state, finishedAt: new Date().toISOString() });
  }
}
