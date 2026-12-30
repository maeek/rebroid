import { Inject, Injectable } from '@nestjs/common';
import type {
  DockerImageUpdateState,
  ImageUpdateCheck,
} from '@rebroid/core/contracts/docker';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import {
  JOB_LOG,
  type JobLogPort,
  type JobReporter,
  type JobStart,
} from '../../../job-log/contracts/job-log.port';
import { HostEnginesService } from '../../hosts/host-engines.service';
import {
  ImageRegistryService,
  isUnsupported,
} from '../../registry/image-registry.service';
import {
  imageUpdateOf,
  questionsOf,
  type NamedImage,
} from '../../registry/image-update-state';
import {
  reportCheck,
  reportSettled,
} from '../../registry/registry-check-report';

export const checkImageUpdatesKind = 'check_image_updates';

/** Who a check is for: a person, or a maintenance task. */
export type CheckStarter = Pick<JobStart, 'taskName' | 'startedByUserId'>;

/** Finds images that have a newer version under one of their names. */
@Injectable()
export class DockerImageUpdateService {
  private readonly checks = new Map<string, Promise<ImageUpdateCheck>>();

  constructor(
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    private readonly engines: HostEnginesService,
    private readonly registry: ImageRegistryService,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  /** Adds what is known to images of a host. */
  withUpdates<Image extends NamedImage>(
    hostId: string,
    images: readonly Image[],
  ): (Image & DockerImageUpdateState)[] {
    const recordOf = this.registry.recordsOf(hostId);
    return images.map((image) => ({
      ...image,
      ...imageUpdateOf(image, recordOf),
    }));
  }

  /** Asks the registries about every image of a host, or joins a running check. */
  async check(
    hostId: string,
    starter: CheckStarter = {},
  ): Promise<ImageUpdateCheck> {
    const running = this.checks.get(hostId);
    if (running) return running;
    const name = await this.nameOf(hostId);
    // Another caller may have started it in the meantime.
    const started = this.checks.get(hostId);
    if (started) return started;
    return this.jobs.run(
      { kind: checkImageUpdatesKind, host: { id: hostId, name }, ...starter },
      async (job) => {
        const check = await this.join(hostId, reportSettled(job));
        reportCheck(job, check);
        return check;
      },
    );
  }

  private join(
    hostId: string,
    onSettled: ReturnType<typeof reportSettled>,
  ): Promise<ImageUpdateCheck> {
    const running = this.checks.get(hostId);
    if (running) return running;
    const check = this.runCheck(hostId, onSettled).finally(() =>
      this.checks.delete(hostId),
    );
    this.checks.set(hostId, check);
    return check;
  }

  /**
   * Checks every host that is connected, one after the other, until each image
   * had its turn. A host that fails does not keep the others from theirs.
   */
  async checkEverywhere(starter: CheckStarter = {}): Promise<void> {
    const failed: string[] = [];
    for (const { id, name, state } of await this.hosts.list()) {
      if (state !== 'connected') continue;
      try {
        await this.jobs.run(
          { kind: checkImageUpdatesKind, host: { id, name }, ...starter },
          (job) => this.checkFully(id, job),
        );
      } catch {
        failed.push(name);
      }
    }
    if (failed.length > 0)
      throw new RequestRejectedError(
        'unavailable',
        `Could not check the images of: ${failed.join(', ')}.`,
      );
  }

  /** A check ends after a while and the next one goes on from there. */
  private async checkFully(hostId: string, job: JobReporter) {
    const onSettled = reportSettled(job);
    let left = Infinity;
    try {
      for (;;) {
        const check = await this.join(hostId, onSettled);
        reportCheck(job, check);
        const { notReached } = check;
        if (notReached === 0 || notReached >= left) return;
        left = notReached;
      }
    } catch (error) {
      if (!isUnsupported(error)) throw error;
      // Nothing is wrong, and its page says it too.
      job.line('The agent of this host is too old for update checks.');
    }
  }

  private async nameOf(hostId: string) {
    const hosts = await this.hosts.list();
    return hosts.find(({ id }) => id === hostId)?.name ?? hostId;
  }

  private async runCheck(
    hostId: string,
    onSettled: ReturnType<typeof reportSettled>,
  ): Promise<ImageUpdateCheck> {
    const { images, usedIds } = await this.read(hostId);
    const report = await this.registry.ask(
      hostId,
      [
        images.filter(({ id }) => usedIds.has(id)).flatMap(questionsOf),
        images.filter(({ id }) => !usedIds.has(id)).flatMap(questionsOf),
      ],
      onSettled,
    );
    const available = this.withUpdates(hostId, images).filter(
      ({ update }) => update === 'available',
    ).length;
    return { ...report, available };
  }

  private async read(hostId: string) {
    const engine = this.engines.of(hostId);
    const [images, containers] = await Promise.all([
      engine.images(),
      engine.containers(),
    ]);
    return {
      images,
      usedIds: new Set(containers.map(({ imageId }) => imageId)),
    };
  }
}
