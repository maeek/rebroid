import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import type {
  ImagePull,
  PullImage,
} from '@rebroid/core/contracts/container-images';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
  type EngineErrorKind,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveContainerImage } from '../../common/container-image-reference';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../docker/contracts/docker-image-runtime.port';
import {
  DOCKER_ORDINARY_RESOURCES,
  type DockerOrdinaryResourcesPort,
} from '../../docker/contracts/docker-ordinary-resources.port';
import { ImageRegistryService } from '../../docker-maintenance/registry/image-registry.service';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import { JOB_LOG, type JobLogPort } from '../../job-log/contracts/job-log.port';
import {
  CONTAINER_IMAGE_REGISTRY_SETTINGS,
  type ContainerImageRegistrySettings,
} from '../../settings/contracts/settings-ports';

const maxActivePulls = 32;
const maxFinishedPulls = 128;
const remotePollMs = 2_000;
/** How long another host may leave a pull unanswered before it counts as failed. */
const remoteSilenceMs = 60_000;

/** The host was out of reach when it was asked, and may answer when it is asked again. */
const silences: readonly EngineErrorKind[] = [
  'unavailable',
  'timeout',
  'connection-lost',
];
const isSilence = (error: unknown) =>
  error instanceof EngineError && silences.includes(error.kind);

@Injectable()
export class ContainerImagePullService implements OnModuleDestroy {
  private readonly logger = new Logger(ContainerImagePullService.name);
  private readonly active = new Map<string, ImagePull>();
  private readonly finished = new Map<string, ImagePull>();
  private readonly stopping = new AbortController();

  constructor(
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    @Inject(CONTAINER_IMAGE_REGISTRY_SETTINGS)
    private readonly settings: ContainerImageRegistrySettings,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(DOCKER_HOSTS)
    private readonly hosts: DockerHostsPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
    private readonly registry: ImageRegistryService,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
    @Inject(DOCKER_ORDINARY_RESOURCES)
    private readonly ordinary: DockerOrdinaryResourcesPort,
  ) {}

  onModuleDestroy() {
    this.stopping.abort(
      new Error('Rebroid stopped while another host was pulling.'),
    );
  }

  async start(
    { image: reference, hostId }: PullImage,
    {
      startedByUserId,
      byApiToken = false,
    }: { startedByUserId?: string; byApiToken?: boolean } = {},
  ): Promise<ImagePull> {
    const image = await this.resolveImage(reference);
    if (byApiToken) this.ordinary.assertImageName(image);
    return hostId === LOCAL_ENGINE_HOST
      ? this.admission.admit('upload', () =>
          this.startLocal(image, startedByUserId),
        )
      : this.startRemote(hostId, image, startedByUserId);
  }

  private async startLocal(
    image: string,
    startedByUserId: string | undefined,
  ): Promise<ImagePull> {
    // Asked before the lookup, so that two requests at once still share one pull.
    if (!this.findActive(LOCAL_ENGINE_HOST, image))
      await this.disk.assertRoom();
    const name = await this.nameOf(LOCAL_ENGINE_HOST);
    const existing = this.findActive(LOCAL_ENGINE_HOST, image);
    if (existing) return { ...existing };
    const job = this.createJob(LOCAL_ENGINE_HOST, image);
    const completion = this.run(job, { name, startedByUserId }, () =>
      this.images.pullImage(image, undefined, (phase) => {
        job.phase = phase;
      }),
    );
    // Admitted by start(); a restore waits for the pull itself.
    this.admission.track(
      'upload',
      `image pull ${job.id} (${image})`,
      completion,
    );
    return { ...job };
  }

  /** Writes nothing of this installation, so a restore neither stops it nor waits for it. */
  private async startRemote(
    hostId: string,
    image: string,
    startedByUserId: string | undefined,
  ): Promise<ImagePull> {
    const name = await this.nameOf(hostId);
    const existing = this.findActive(hostId, image);
    if (existing) return { ...existing };
    const { images } = this.hosts.remote(hostId).ports;
    const job = this.createJob(hostId, image);
    void this.run(job, { name, startedByUserId }, () =>
      this.pullRemotely(job, images),
    );
    return { ...job };
  }

  private findActive(hostId: string, image: string) {
    return [...this.active.values()].find(
      (job) => job.hostId === hostId && job.image === image,
    );
  }

  private createJob(hostId: string, image: string): ImagePull {
    if (this.active.size >= maxActivePulls) {
      throw new RequestRejectedError(
        'unavailable',
        'Too many image pulls are active.',
      );
    }
    const job: ImagePull = {
      id: randomUUID(),
      image,
      hostId,
      phase: 'queued',
    };
    this.active.set(job.id, job);
    return job;
  }

  get(id: string) {
    const job = this.active.get(id) ?? this.finished.get(id);
    if (!job)
      throw new RequestRejectedError(
        'not_found',
        'Image pull job was not found.',
      );
    return { ...job };
  }

  private async resolveImage(reference: string) {
    const settings = await this.settings.getSettings();
    return resolveContainerImage(reference, settings.dockerImageRegistry);
  }

  private async run(
    job: ImagePull,
    { name, startedByUserId }: { name: string; startedByUserId?: string },
    pull: () => Promise<void>,
  ) {
    const log = this.jobs.start({
      kind: 'image_pull',
      subject: job.image,
      host: { id: job.hostId, name },
      startedByUserId,
    });
    try {
      await pull();
      // Before the end is told, so that a list read after it knows the new state.
      await this.registry.notePull(job.hostId, job.image);
      job.phase = 'pulled';
      log.succeed();
    } catch (error) {
      job.phase = 'failed';
      log.fail(
        'The image could not be pulled. Check its name, its tag and whether the registry needs a sign-in.',
      );
      this.logger.warn(
        `Image pull ${job.id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.finished.set(job.id, job);
      this.active.delete(job.id);
      if (this.finished.size > maxFinishedPulls) {
        const oldest = this.finished.keys().next();
        if (!oldest.done) this.finished.delete(oldest.value);
      }
    }
  }

  private async nameOf(hostId: string) {
    const hosts = await this.hosts.list().catch(() => []);
    return hosts.find(({ id }) => id === hostId)?.name ?? hostId;
  }

  /** Asks for the pull once, whatever comes back, and then only how it is going. */
  private async pullRemotely(job: ImagePull, images: EnginePorts['images']) {
    const { hostId, image } = job;
    const { signal } = this.stopping;
    const { id } = await images.startPull(hostId, image);
    let answeredAt = performance.now();
    for (;;) {
      await delay(remotePollMs, undefined, { signal });
      try {
        const { phase, message } = await images.pullProgress(
          { hostId, id },
          signal,
        );
        // An `EngineError` makes the agent's text one short line.
        if (phase === 'failed')
          throw new EngineError('failed', message ?? undefined);
        if (phase === 'pulled') return;
        job.phase = phase;
        answeredAt = performance.now();
      } catch (error) {
        const silentFor = performance.now() - answeredAt;
        if (!isSilence(error) || silentFor >= remoteSilenceMs) throw error;
      }
    }
  }
}
