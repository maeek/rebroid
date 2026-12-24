import type { SupportedGappsAndroidVersion } from '@rebroid/core/android/redroid-runtime';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { DockerImageRuntimeMetadataPort } from '../../docker/contracts/docker-image-runtime-metadata.port';
import type { GappsWorkerRecipe } from '../../docker/contracts/docker-gapps-worker.port';
import type { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import type { GappsBuildPreset } from '@rebroid/core/contracts/container-images';
import type { ContainerImageBuildArchiveService } from '../services/container-image-build-archive.service';
import type { ContainerImageBuildJobService } from '../services/container-image-build-job.service';
import type { ContainerImageGappsCacheService } from '../services/container-image-gapps-cache.service';
import type { ContainerImageGappsSourceService } from '../services/container-image-gapps-source.service';
import type { ContainerImageGappsWorkerService } from '../services/container-image-gapps-worker.service';
import type { ContainerImageGappsPackageService } from '../services/container-image-gapps-package.service';
import {
  gappsDockerfile,
  gappsRuntimeMetadata,
  validateImageMetadata,
  type GappsImageStartup,
} from './image';

interface Services {
  jobs: ContainerImageBuildJobService;
  sources: ContainerImageGappsSourceService;
  cache: ContainerImageGappsCacheService;
  worker: ContainerImageGappsWorkerService;
  packages: ContainerImageGappsPackageService;
  archive: ContainerImageBuildArchiveService;
  images: DockerImageRuntimePort;
  metadata: DockerImageRuntimeMetadataPort;
}

type Payload = Awaited<
  ReturnType<ContainerImageGappsPackageService['validate']>
>;

/** One instance per admitted job. Recipes never own resources beyond this lifetime. */
export class GappsBuildOperations {
  private readonly version: SupportedGappsAndroidVersion;
  private readonly id: string;
  private base?: { startup: GappsImageStartup; dockerfile: string };
  private revision?: string;
  private archive?: { packagePath: string; sha256: string; key: string };
  private temporary?: string;
  private directory?: string;
  private payload?: Payload;
  private patched = false;
  private imageId?: string;

  constructor(
    private readonly job: ContainerImageBuildJob,
    private readonly preset: GappsBuildPreset,
    private readonly signal: AbortSignal,
    private readonly services: Services,
  ) {
    this.version = preset.androidVersion;
    this.id = job.id;
  }

  async pullBase() {
    const { images, jobs } = this.services;
    await images.pullImage(this.job.baseImage, (message) =>
      jobs.recordProgress(this.id, message),
    );
    this.signal.throwIfAborted();
    const inspect = await images.inspectImage(this.job.baseImage);
    const resolvedBaseDigest = inspect.RepoDigests?.[0] ?? inspect.Id;
    const entrypoint = inspect.Config?.Entrypoint;
    if (!Array.isArray(entrypoint) || entrypoint[0] !== '/init') {
      throw new Error(
        `Base image ${this.job.baseImage} must start ReDroid /init.`,
      );
    }
    const startup = {
      entrypoint: [
        ...entrypoint.filter((arg) => !arg.startsWith('ro.setupwizard.mode=')),
        'ro.setupwizard.mode=DISABLED',
      ],
      cmd: inspect.Config?.Cmd ?? [],
    };
    const dockerfile = gappsDockerfile(
      resolvedBaseDigest,
      this.version,
      startup,
    );
    this.base = { startup, dockerfile };
    await jobs.updateBuildDetails(this.id, { resolvedBaseDigest, dockerfile });
  }

  async resolveMindTheGapps(branch: string) {
    const revision = await this.services.sources.resolveRevision(
      branch,
      this.signal,
    );
    await this.services.jobs.updateBuildDetails(this.id, {
      mindTheGappsRevision: revision,
    });
    await this.useRevision(revision);
  }

  async useRevision(revision: string) {
    this.revision = revision;
    await this.services.jobs.appendLog(
      this.id,
      `Source: ${this.preset.sourceRepository} at ${revision}`,
    );
  }

  async obtainPackage(recipe: GappsWorkerRecipe, suffix: string) {
    const { revision, id, signal, version } = this;
    if (!revision || this.archive)
      throw new Error('Expected one resolved package source.');
    const { cache, worker, jobs } = this.services;
    const key = revision + suffix;
    const cached = await cache.findVerified(version, key, signal);
    if (cached) {
      this.archive = { ...cached, key };
      await jobs.updateBuildDetails(id, {
        cacheState: 'hit',
        packageSha256: cached.sha256,
      });
      await jobs.appendLog(id, 'Using verified cached GApps package.');
      return;
    }
    await jobs.updateBuildDetails(id, { cacheState: 'miss' });
    signal.throwIfAborted();
    this.temporary = await worker.buildPackage(
      id,
      this.preset,
      revision,
      signal,
      recipe,
    );
    signal.throwIfAborted();
    const sha256 = await cache.calculateSha256(this.temporary, signal);
    this.archive = { packagePath: this.temporary, sha256, key };
    await jobs.updateBuildDetails(id, { packageSha256: sha256 });
  }

  async verifyPackage(expected: string, components: string) {
    if (this.archive?.sha256 !== expected)
      throw new Error(
        `Android ${this.version} package differs from the verified x86-64 recipe.`,
      );
    await this.services.jobs.appendLog(
      this.id,
      `Verified x86-64 package · ${components}`,
    );
  }

  async validatePayload() {
    const { archive, id, version, signal } = this;
    if (!archive || this.directory)
      throw new Error('Expected one unstaged package.');
    const { packages, cache, jobs } = this.services;
    this.directory = await packages.extract(archive.packagePath, id, signal);
    signal.throwIfAborted();
    this.payload = await packages.validate(this.directory, signal);
    signal.throwIfAborted();
    if (this.temporary) {
      await cache.promote(
        this.temporary,
        version,
        archive.key,
        archive.sha256,
        signal,
      );
      this.temporary = undefined;
      await jobs.updateBuildDetails(id, { cacheState: 'built' });
    }
    await jobs.updateBuildDetails(id, {
      validationResults: { payload: this.payload },
    });
  }

  async patchImage() {
    if (!this.base || !this.directory || !this.payload)
      throw new Error(
        'Patch requires a pinned base and validated Google packages.',
      );
    const { images, archive, jobs } = this.services;
    const targetImage = this.job.targetImage;
    await images.buildImage({
      context: archive.createDirectoryTar(this.base.dockerfile, this.directory),
      targetImage,
      operationName: 'container_image_gapps_patch',
      description: `Build GApps image ${targetImage}`,
      timeoutMs: 60 * 60 * 1000,
      signal: this.signal,
      onProgress: (message) => jobs.recordProgress(this.id, message),
    });
    this.patched = true;
  }

  async validateImage() {
    if (!this.patched || !this.base)
      throw new Error('Image has not been built.');
    const { images, jobs, metadata } = this.services;
    const targetImage = this.job.targetImage;
    const inspect = await images.inspectImage(targetImage);
    const image = validateImageMetadata(
      targetImage,
      this.version,
      inspect,
      this.base.startup,
    );
    await jobs.updateBuildDetails(this.id, {
      validationResults: { payload: this.payload, image },
    });
    this.signal.throwIfAborted();
    await metadata.upsert({
      imageRef: targetImage,
      imageId: inspect.Id,
      ...gappsRuntimeMetadata(this.version),
    });
    this.imageId = inspect.Id;
  }

  result() {
    if (!this.imageId || !this.archive)
      throw new Error('Builder did not validate the output image.');
    return { imageId: this.imageId, cacheKey: this.archive.key };
  }

  async cleanup() {
    try {
      if (this.temporary)
        await this.services.cache.removeTemporary(this.temporary);
    } finally {
      if (this.directory) await this.services.packages.cleanup(this.directory);
    }
  }
}
