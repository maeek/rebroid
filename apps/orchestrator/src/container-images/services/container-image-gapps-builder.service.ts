import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import {
  DOCKER_IMAGE_RUNTIME_METADATA,
  type DockerImageRuntimeMetadataPort,
} from '../../docker/contracts/docker-image-runtime-metadata.port';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../docker/contracts/docker-image-runtime.port';
import {
  DOCKER_ORDINARY_RESOURCES,
  type DockerOrdinaryResourcesPort,
} from '../../docker/contracts/docker-ordinary-resources.port';
import { gappsBuilderFor } from '../gapps/registry';
import { GappsBuildOperations } from '../gapps/operations';
import { gappsDockerfile, gappsRuntimeMetadata } from '../gapps/image';
import type { StartGappsBuild } from '@rebroid/core/contracts/container-images';
import type { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import { validateContainerImageBuildReference } from '../utils/container-image-reference';
import { ContainerImageBuildArchiveService } from './container-image-build-archive.service';
import { ContainerImageBuildJobService } from './container-image-build-job.service';
import { ContainerImageBuildLifecycleService } from './container-image-build-lifecycle.service';
import { ContainerImageGappsCacheService } from './container-image-gapps-cache.service';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { ContainerImageGappsPackageService } from './container-image-gapps-package.service';
import { ContainerImageGappsPresetService } from './container-image-gapps-preset.service';
import { ContainerImageGappsSourceService } from './container-image-gapps-source.service';
import { ContainerImageGappsWorkerService } from './container-image-gapps-worker.service';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';

const gappsQueueRetryMs = 5_000;

@Injectable()
export class ContainerImageGappsBuilderService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ContainerImageGappsBuilderService.name);
  private readonly cacheOperations = new KeyedSerialQueue<string | null>();
  private draining = false;
  private drainRequested = false;
  private retryTimer?: NodeJS.Timeout;
  private stopping = false;

  constructor(
    private readonly jobs: ContainerImageBuildJobService,
    private readonly presets: ContainerImageGappsPresetService,
    private readonly sources: ContainerImageGappsSourceService,
    private readonly cache: ContainerImageGappsCacheService,
    private readonly worker: ContainerImageGappsWorkerService,
    private readonly packages: ContainerImageGappsPackageService,
    private readonly archive: ContainerImageBuildArchiveService,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    @Inject(DOCKER_IMAGE_RUNTIME_METADATA)
    private readonly metadata: DockerImageRuntimeMetadataPort,
    private readonly features: FeatureFlagsService,
    private readonly lifecycle: ContainerImageBuildLifecycleService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
    @Inject(DOCKER_ORDINARY_RESOURCES)
    private readonly ordinary: DockerOrdinaryResourcesPort,
  ) {}

  async onModuleInit() {
    await this.jobs.failInterruptedJobs();
    // Queued builds wait while a restore holds admission and resume if it is abandoned.
    this.admission.onReopen(() => this.scheduleDrain());
    this.scheduleDrain();
  }

  onModuleDestroy() {
    this.stopping = true;
    clearTimeout(this.retryTimer);
  }

  startBuild(
    dto: StartGappsBuild,
    { byApiToken = false }: { byApiToken?: boolean } = {},
  ) {
    if (byApiToken && dto.targetImage)
      this.ordinary.assertImageName(dto.targetImage);
    return this.admission.admit('upload', () => this.queueBuild(dto));
  }

  private async queueBuild(dto: StartGappsBuild) {
    this.features.assertEnabled('feature.image-builder');
    await this.disk.assertRoom();
    const resources = await this.presets.list();
    if (!resources.resources.canBuild) {
      throw new RequestRejectedError(
        'conflict',
        resources.resources.messages.join(' '),
      );
    }
    const preset = this.presets.getPreset(dto.androidVersion);
    const targetImage = validateContainerImageBuildReference(
      dto.targetImage ?? preset.defaultTargetImage,
      'Target image',
    );
    const dockerfile = gappsDockerfile(preset.baseImage, dto.androidVersion);
    const job = await this.jobs.createQueuedJob({
      recipeId: null,
      workflow: preset.workflow,
      targetImage,
      baseImage: preset.baseImage,
      ...gappsRuntimeMetadata(dto.androidVersion),
      dockerfile,
      contextFileIds: [],
      buildKind: 'redroid_gapps_patch',
    });
    this.scheduleDrain();
    return job;
  }

  async clearCache(androidVersion: string) {
    if (this.lifecycle.hasActiveGappsBuild(androidVersion)) {
      throw new RequestRejectedError(
        'conflict',
        `Cannot clear Android ${androidVersion} cache during an active build.`,
      );
    }
    return this.cacheOperations.run(androidVersion, () =>
      this.cache.clear(androidVersion),
    );
  }

  private scheduleDrain() {
    if (this.stopping || this.retryTimer) return;
    this.drainRequested = true;
    if (this.draining) return;
    this.draining = true;
    queueMicrotask(() => void this.drain());
  }

  private retryDrain() {
    if (this.stopping || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.scheduleDrain();
    }, gappsQueueRetryMs).unref();
  }

  /** A restore is draining admitted work; queued builds wait. */
  private admissionClosed() {
    return this.admission.state === 'closed';
  }

  private async drain() {
    try {
      while (this.drainRequested && !this.stopping) {
        if (this.admissionClosed()) return;
        this.drainRequested = false;
        const job = await this.jobs.findNextQueuedGappsJob();
        if (this.stopping) return;
        if (!job && !this.lifecycle.hasActiveGappsBuild()) continue;
        if (!(await this.lifecycle.confirmGappsSlotAvailable())) {
          this.retryDrain();
          return;
        }
        if (this.admissionClosed()) {
          this.drainRequested = true;
          return;
        }
        if (job && !this.stopping) {
          await this.runBuild(job);
          this.drainRequested = true;
        }
      }
    } catch (error) {
      this.logger.error(`GApps build queue failed: ${getErrorMessage(error)}`);
      this.retryDrain();
    } finally {
      this.draining = false;
    }
  }

  private runBuild(job: ContainerImageBuildJob) {
    let build: GappsBuildOperations | undefined;
    return this.lifecycle.run(
      job,
      (signal) =>
        this.cacheOperations.run(job.androidVersion, async () => {
          signal.throwIfAborted();
          const { preset, steps } = gappsBuilderFor(job.androidVersion);
          if (
            job.workflow &&
            job.workflow.builderId !== preset.workflow.builderId
          ) {
            throw new Error(
              'The queued Google Play builder changed. Start a new build.',
            );
          }
          if (!job.workflow)
            await this.jobs.updateBuildDetails(job.id, {
              workflow: preset.workflow,
            });
          build = new GappsBuildOperations(job, preset, signal, {
            jobs: this.jobs,
            sources: this.sources,
            cache: this.cache,
            worker: this.worker,
            packages: this.packages,
            archive: this.archive,
            images: this.images,
            metadata: this.metadata,
          });
          for (const step of steps) {
            signal.throwIfAborted();
            await this.jobs.updateBuildDetails(job.id, { phase: step.id });
            signal.throwIfAborted();
            await step.run(build);
          }
          const { imageId, cacheKey } = build.result();
          await this.cache
            .retainOnly(preset.androidVersion, cacheKey)
            .catch((error) => {
              this.logger.warn(
                `Could not prune older Android ${preset.androidVersion} GApps caches: ${getErrorMessage(error)}`,
              );
            });
          return imageId;
        }),
      async () => build?.cleanup(),
    );
  }
}
