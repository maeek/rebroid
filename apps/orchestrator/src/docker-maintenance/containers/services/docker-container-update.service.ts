import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type {
  ContainerUpdate,
  ContainerUpdateCheck,
  DockerContainerRow,
  DockerImageUpdateState,
  DockerListedContainer,
  StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import {
  isPinnedReference,
  taggedReference,
  type PlatformContainer,
} from '@rebroid/engine-adapter/contracts';
import { setTimeout as delay } from 'node:timers/promises';
import pLimit from 'p-limit';
import { abortable } from '../../../common/abortable';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import {
  JOB_LOG,
  type JobLogPort,
  type JobReporter,
  type OpenJob,
} from '../../../job-log/contracts/job-log.port';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import {
  canBeUpdated,
  HostEnginesService,
  type HostEngine,
} from '../../hosts/host-engines.service';
import { hasEnded } from '../../hosts/own-docker-host.service';
import { ImageRegistryService } from '../../registry/image-registry.service';
import {
  containerUpdateOf,
  HostImages,
  type RegistryQuestion,
} from '../../registry/image-update-state';
import {
  reportCheck,
  reportSettled,
} from '../../registry/registry-check-report';

/** Few at once, because they share the engine's reads with every open page. */
const lookupsAtOnce = 3;
/** A list waits no longer than this for the states, and comes without them. */
const listPatienceMs = 2_000;
const followEveryMs = 2_000;
/** How long a host may say nothing about an update until its job says that nobody knows. */
const followSilenceMs = 60_000;

const phaseLines: Partial<Record<ContainerUpdate['phase'], string>> = {
  pulling: 'Pulling the image.',
  replacing: 'Replacing the container.',
  checking: 'Waiting for the new container to keep running.',
};

const nothingKnown: DockerImageUpdateState = {
  update: null,
  updateReference: null,
  updateCheckedAt: null,
};

const endUpdate = (job: OpenJob, { phase, image }: ContainerUpdate) => {
  if (phase === 'failed') {
    job.fail('The container could not be updated.');
    return;
  }
  if (phase === 'restored')
    job.line(
      'The new container did not keep running, so the old one runs again.',
      'warning',
    );
  else if (phase === 'unchanged') job.line(`${image} has no newer version.`);
  else job.line(`The container runs the newest ${image}.`, 'success');
  job.succeed();
};

/**
 * Finds containers whose image has a newer version, on the host or in its
 * registry, and updates them.
 */
@Injectable()
export class DockerContainerUpdateService implements OnModuleDestroy {
  /**
   * The image names of containers by id, for each host, where a list shows only
   * the id of an image whose name another has taken. They never change.
   */
  private readonly names = new Map<string, Map<string, Promise<string>>>();
  private readonly checks = new Map<string, Promise<ContainerUpdateCheck>>();
  /** The jobs that pull. Their end says what the registry has. */
  private readonly pulling = new Set<string>();
  private readonly limitLookups = pLimit(lookupsAtOnce);
  private readonly stopping = new AbortController();

  constructor(
    private readonly hosts: DockerHostResourcesService,
    private readonly engines: HostEnginesService,
    private readonly registry: ImageRegistryService,
    @Inject(DOCKER_HOSTS) private readonly dockerHosts: DockerHostsPort,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  onModuleDestroy() {
    this.stopping.abort();
  }

  /** Adds what is known to all the containers of a host. */
  async withUpdates(
    hostId: string,
    rows: DockerListedContainer[],
  ): Promise<Omit<DockerContainerRow, 'usage'>[]> {
    this.forgetOthers(hostId, rows);
    const states = await this.knownStates(hostId, rows.filter(canBeUpdated));
    return rows.map((row) => ({
      ...row,
      ...(states.get(row.id) ?? nothingKnown),
    }));
  }

  /** Asks the registries about the images of a host's containers, or joins a running check. */
  async check(
    hostId: string,
    startedByUserId?: string,
  ): Promise<ContainerUpdateCheck> {
    const host = await this.hostOf(hostId);
    const running = this.checks.get(hostId);
    if (running) return running;
    const check = this.jobs
      .run({ kind: 'check_image_updates', host, startedByUserId }, (job) =>
        this.runCheck(hostId, job),
      )
      .finally(() => this.checks.delete(hostId));
    this.checks.set(hostId, check);
    return check;
  }

  async start(
    hostId: string,
    containerId: string,
    {
      byApiToken,
      startedByUserId,
    }: { byApiToken: boolean; startedByUserId?: string },
  ): Promise<StartedContainerUpdate> {
    const started = await this.hosts
      .changes(hostId, byApiToken)
      .containers.startUpdate(containerId);
    this.pulling.add(started.id);
    void this.follow(hostId, started.id, startedByUserId);
    return started;
  }

  /** Writes down what becomes of an update, also when nobody looks at its page. */
  private async follow(
    hostId: string,
    id: string,
    startedByUserId: string | undefined,
  ) {
    const { signal } = this.stopping;
    let job: OpenJob | undefined;
    let phase: ContainerUpdate['phase'] | undefined;
    let answeredAt = performance.now();
    const host = await this.hostOf(hostId).catch(() => ({
      id: hostId,
      name: hostId,
    }));
    while (!signal.aborted) {
      const update = await this.progress(hostId, id).catch(() => null);
      if (update) {
        answeredAt = performance.now();
        job ??= this.jobs.start({
          kind: 'container_update',
          subject: update.name,
          host,
          startedByUserId,
        });
        if (update.phase !== phase) {
          phase = update.phase;
          const line = phaseLines[phase];
          if (line) job.line(line);
        }
        if (hasEnded(update)) {
          endUpdate(job, update);
          return;
        }
      } else if (performance.now() - answeredAt > followSilenceMs) {
        job?.fail(
          'The host stopped answering, so the container may or may not be updated.',
        );
        return;
      }
      await delay(followEveryMs, undefined, { signal }).catch(() => undefined);
    }
  }

  private async hostOf(hostId: string) {
    const hosts = await this.dockerHosts.list();
    return {
      id: hostId,
      name: hosts.find(({ id }) => id === hostId)?.name ?? hostId,
    };
  }

  /** Of an update or an edit. Only an update says what the registry has. */
  async progress(hostId: string, id: string): Promise<ContainerUpdate> {
    const update = await this.hosts.of(hostId).containers.updateProgress(id);
    if (
      hasEnded(update) &&
      this.pulling.delete(id) &&
      update.phase !== 'failed'
    )
      await this.registry.notePull(hostId, update.image);
    return update;
  }

  /** What is known without a registry. A host that is slow costs a list its states, not its rows. */
  private async knownStates(
    hostId: string,
    containers: readonly DockerListedContainer[],
  ): Promise<Map<string, DockerImageUpdateState>> {
    if (containers.length === 0) return new Map();
    const patience = AbortSignal.timeout(listPatienceMs);
    try {
      const engine = this.engines.of(hostId);
      const images = new HostImages(await abortable(engine.images(), patience));
      const recordOf = this.registry.recordsOf(hostId);
      return new Map(
        await Promise.all(
          containers.map(async (container) => {
            const reference = await abortable(
              this.referenceOf(hostId, container, engine),
              patience,
            ).catch(() => null);
            return [
              container.id,
              reference === null
                ? nothingKnown
                : images.stateOf(container, reference, recordOf),
            ] as const;
          }),
        ),
      );
    } catch {
      return new Map();
    }
  }

  private async runCheck(
    hostId: string,
    job: JobReporter,
  ): Promise<ContainerUpdateCheck> {
    const engine = this.engines.of(hostId);
    const [containers, rows] = await Promise.all([
      engine.updatableContainers(),
      engine.images(),
    ]);
    const images = new HostImages(rows);
    const questions = await Promise.all(
      containers.map(async (container) => {
        const reference = await this.referenceOf(
          hostId,
          container,
          engine,
        ).catch(() => null);
        return reference === null
          ? null
          : images.questionOf(container, reference);
      }),
    );
    const report = await this.registry.ask(
      hostId,
      [
        questions.filter(
          (question): question is RegistryQuestion =>
            question !== null && question !== 'replaced',
        ),
      ],
      reportSettled(job),
    );
    const recordOf = this.registry.recordsOf(hostId);
    const available = questions.filter(
      (question) => containerUpdateOf(question, recordOf) === 'available',
    ).length;
    const check = { ...report, available };
    reportCheck(job, check);
    return check;
  }

  /** The name a container was created with, or null when it names one exact image. */
  private async referenceOf(
    hostId: string,
    { id, image }: Pick<PlatformContainer, 'id' | 'image'>,
    engine: HostEngine,
  ) {
    const name =
      isPinnedReference(image) && !image.includes('@')
        ? await this.nameOf(hostId, id, engine)
        : image;
    return isPinnedReference(name) ? null : taggedReference(name);
  }

  private nameOf(hostId: string, id: string, engine: HostEngine) {
    const names = this.names.get(hostId) ?? new Map<string, Promise<string>>();
    this.names.set(hostId, names);
    const known = names.get(id);
    if (known) return known;
    const name = this.limitLookups(async () => {
      const { Config } = (await engine.inspectContainer(id)) as {
        Config: { Image: string };
      };
      return Config.Image;
    });
    names.set(id, name);
    // It is asked for again. The container may be gone, or its host away.
    name.catch(() => names.delete(id));
    return name;
  }

  private forgetOthers(hostId: string, rows: readonly { id: string }[]) {
    const names = this.names.get(hostId);
    if (!names) return;
    const present = new Set(rows.map(({ id }) => id));
    for (const id of names.keys()) if (!present.has(id)) names.delete(id);
  }
}
