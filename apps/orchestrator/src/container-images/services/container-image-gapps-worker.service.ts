import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { posix } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import tar from 'tar-stream';
import {
  DOCKER_GAPPS_WORKER,
  type DockerGappsWorkerPort,
  type GappsWorkerRecipe,
} from '../../docker/contracts/docker-gapps-worker.port';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../docker/contracts/docker-image-runtime.port';
import type { GappsBuildPreset } from '@rebroid/core/contracts/container-images';
import { ContainerImageBuildArchiveService } from './container-image-build-archive.service';
import { ContainerImageBuildJobService } from './container-image-build-job.service';
import { ContainerImageGappsCacheService } from './container-image-gapps-cache.service';

const maxPackageBytes = 2 * 1024 ** 3;
const workerImageVersion = '3';

@Injectable()
export class ContainerImageGappsWorkerService {
  private readonly logger = new Logger(ContainerImageGappsWorkerService.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(DOCKER_GAPPS_WORKER)
    private readonly worker: DockerGappsWorkerPort,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    private readonly archive: ContainerImageBuildArchiveService,
    private readonly jobs: ContainerImageBuildJobService,
    private readonly cache: ContainerImageGappsCacheService,
  ) {}

  async buildPackage(
    jobId: string,
    preset: GappsBuildPreset,
    revision: string,
    signal: AbortSignal,
    recipe: GappsWorkerRecipe,
  ) {
    signal.throwIfAborted();
    await this.ensureWorkerImage(signal);
    signal.throwIfAborted();
    const packageDestination = await this.cache.createTemporaryPath(jobId);
    try {
      await rm(packageDestination, { force: true });
      await this.worker.run({
        image: this.config.getOrThrow<string>('app.gappsPatcher.image'),
        jobId,
        androidVersion: preset.androidVersion,
        recipe,
        sourceRepository: preset.sourceRepository,
        sourceRevision: revision,
        signal,
        onLog: (message) => this.jobs.recordProgress(jobId, message),
        consumeArchive: (source, signal) =>
          this.extractPackageFromDockerArchive(
            source,
            packageDestination,
            signal,
          ),
      });
      signal.throwIfAborted();
      return packageDestination;
    } catch (error) {
      await this.cache.removeTemporary(packageDestination);
      throw error;
    }
  }

  private async ensureWorkerImage(signal: AbortSignal) {
    const image = this.config.getOrThrow<string>('app.gappsPatcher.image');
    if (await this.images.imageExists(image)) {
      const inspect = await this.images.inspectImage(image);
      if (
        inspect.Config?.Labels?.['com.rebroid.gapps-patcher.version'] ===
        workerImageVersion
      )
        return;
    }

    signal.throwIfAborted();
    const context = this.archive.createFilesystemTar(
      this.config.getOrThrow<string>('app.gappsPatcher.buildContext'),
    );
    await this.images.buildImage({
      context,
      targetImage: image,
      operationName: 'container_image_gapps_worker_image',
      description: 'Build isolated GApps patch worker image',
      timeoutMs: 15 * 60 * 1000,
      signal,
      onProgress: (message) => this.logger.debug(message),
    });
  }

  private async extractPackageFromDockerArchive(
    source: Readable,
    destination: string,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const extract = tar.extract();
    const [copy, transfer] = await Promise.allSettled([
      this.writePackage(extract, destination, signal),
      pipeline(source, extract, { signal }),
    ]);
    if (copy.status === 'rejected') throw copy.reason;
    if (transfer.status === 'rejected') throw transfer.reason;
  }

  private async writePackage(
    extract: tar.Extract,
    destination: string,
    signal: AbortSignal,
  ) {
    let written = false;
    for await (const entry of extract) {
      const { header } = entry;
      if (written || posix.basename(header.name) !== 'package.zip') {
        entry.resume();
        continue;
      }
      if (header.type !== 'file')
        throw new Error('Generated GApps package is not a regular file.');
      if (header.size > maxPackageBytes)
        throw new Error('Generated GApps package exceeds 2 GB.');
      await pipeline(entry, createWriteStream(destination, { flags: 'wx' }), {
        signal,
      });
      written = true;
    }
    if (!written)
      throw new Error('GApps patch worker did not return a package.');
  }
}
