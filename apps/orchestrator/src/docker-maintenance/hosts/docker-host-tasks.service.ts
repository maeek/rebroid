import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  dockerTaskHostsSchema,
  type DockerTaskDefaultHosts,
  type DockerTaskHosts,
} from '@rebroid/core/contracts/scheduled-tasks';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  JOB_LOG,
  type JobLogPort,
  type JobReporter,
} from '../../job-log/contracts/job-log.port';
import type {
  ScheduledTaskActionContribution,
  ScheduledTaskActionPayload,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';

interface DockerHostTask {
  /** The type of the action, which its jobs are listed under. */
  kind: string;
  /** Where a task works that says nothing, as every task from before the choice. */
  defaultHosts: DockerTaskDefaultHosts;
  run(hostId: string, job: JobReporter): Promise<unknown>;
  /** What to call it when it failed on some of several hosts, such as "check the images of". */
  work: string;
}

/** An unreadable choice must never turn into the default, which may be another host. */
const chosenHosts = (
  payload: ScheduledTaskActionPayload | undefined,
): DockerTaskHosts | null => {
  if (payload?.hosts === undefined || payload.hosts === null) return null;
  const hosts = dockerTaskHostsSchema.safeParse(payload.hosts);
  if (!hosts.success)
    throw new BadRequestException(
      'hosts must be "all" or a list of the ids of Docker hosts.',
    );
  return hosts.data;
};

/** Lets a maintenance action work on the Docker hosts that its task names, each with a job of its own. */
@Injectable()
export class DockerHostTasksService {
  constructor(
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  action({
    kind,
    defaultHosts,
    run,
    work,
  }: DockerHostTask): Pick<
    ScheduledTaskActionContribution,
    'runsOn' | 'defaultHosts' | 'keepsOwnJobs' | 'normalizePayload' | 'run'
  > {
    return {
      runsOn: 'docker-hosts',
      defaultHosts,
      keepsOwnJobs: true,
      normalizePayload: (payload) => {
        const hosts = chosenHosts(payload);
        return hosts && { hosts };
      },
      run: async (payload, { taskName, startedByUserId }) => {
        const targets = await this.targetsOf(
          chosenHosts(payload) ?? (defaultHosts === 'all' ? 'all' : null),
        );
        const failed: { name: string; error: unknown }[] = [];
        // One after the other, and one that fails does not keep the others from theirs.
        for (const { id, name } of targets) {
          try {
            await this.jobs.run(
              { kind, host: { id, name }, taskName, startedByUserId },
              (job) => run(id, job),
            );
          } catch (error) {
            failed.push({ name, error });
          }
        }
        if (failed.length === 0) return;
        if (targets.length === 1) throw failed[0].error;
        throw new RequestRejectedError(
          'unavailable',
          `Could not ${work}: ${failed.map(({ name }) => name).join(', ')}.`,
        );
      },
    };
  }

  /**
   * All means those that are there now. One that was chosen by name counts
   * while it is away too, so that its part of the task fails for all to see.
   * Null is a task that nobody chose anything for: it works on Rebroid's own
   * server, and there is nothing to do where that has no engine.
   */
  private async targetsOf(chosen: DockerTaskHosts | null) {
    const hosts = await this.hosts.list();
    if (chosen === null)
      return hosts.filter(({ id }) => id === LOCAL_ENGINE_HOST);
    if (chosen === 'all')
      return hosts.filter(({ state }) => state === 'connected');
    const targets = hosts.filter(({ id }) => chosen.includes(id));
    if (targets.length === 0)
      throw new RequestRejectedError(
        'unavailable',
        'None of the agents that this task was set up for is there any more.',
      );
    return targets;
  }
}
