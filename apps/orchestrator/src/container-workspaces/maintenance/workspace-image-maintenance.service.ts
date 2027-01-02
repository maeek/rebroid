import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { repositoryOf } from '@rebroid/core/container-workspaces/own-image';
import { getErrorMessage } from '../../common/error-message';
import { isRequestRejection } from '../../common/errors/request-rejected.error';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../docker/contracts/docker-image-runtime.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../docker/contracts/docker-platform-images.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import { workspaceImages } from '../catalog/workspace-images';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceImagesInUse } from './workspace-images-in-use';

const releaseRepositories = new Set(
  workspaceImages.map(({ repository }) => repositoryOf(repository)),
);

/** What the maintenance tasks do to the images of containers. They never touch a container or a volume. */
@Injectable()
export class WorkspaceImageMaintenance {
  private readonly logger = new Logger(WorkspaceImageMaintenance.name);

  constructor(
    private readonly inUse: WorkspaceImagesInUse,
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly runtime: WorkspaceRuntimeService,
    private readonly features: FeatureFlagsService,
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly platformImages: DockerPlatformImagesPort,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {}

  /**
   * Removes what earlier releases left: an image without a tag, from a
   * repository of this release's catalog, that no start uses any more. An added
   * registry has no say in it, because its file could name anybody's
   * repository. The engine still refuses an image that a container has.
   */
  async removeOld(): Promise<{ removed: string[] }> {
    const candidates = (await this.platformImages.listPlatformImages()).filter(
      ({ managed, repoTags, repoDigests }) =>
        !managed &&
        repoTags.length === 0 &&
        repoDigests.length > 0 &&
        repoDigests.every((name) =>
          releaseRepositories.has(repositoryOf(name)),
        ),
    );
    const removed: string[] = [];
    const failed: string[] = [];
    for (const { id, repoDigests } of candidates) {
      // Read again for each, because a template may be saved meanwhile.
      const needed = await this.inUse.digests();
      if (repoDigests.some((name) => needed.has(name.replace(/^.*@/, ''))))
        continue;
      try {
        const { relatedContainers } =
          await this.platformImages.getPlatformImageDetails(id);
        if (relatedContainers.length > 0) continue;
        await this.platformImages.removePlatformImage(id);
        removed.push(id);
      } catch (error) {
        if (isRequestRejection(error, 'not_found')) continue;
        // Anything else is not about this image alone, such as a silent engine.
        if (!isRequestRejection(error, 'conflict')) throw error;
        this.logger.warn(
          `Could not remove the old container image ${repoDigests[0]}: ${getErrorMessage(error)}`,
        );
        failed.push(id);
      }
    }
    if (failed.length > 0)
      throw new Error(
        `Docker did not remove every old container image. Removed: ${removed.length}, not removed: ${failed.length}.`,
      );
    return { removed };
  }

  /**
   * Pulls the images of the templates that are on, one after another, unless
   * the engine has them. A tag that the engine has is not looked up again. The
   * file of an added registry is not read either: only its stored copy counts.
   */
  async downloadMissing(): Promise<{ downloaded: string[] }> {
    const templates = await this.templates.list();
    const references = new Set(
      templates
        .filter(({ enabled }) => enabled)
        .map((template) => this.inUse.referenceOf(template))
        .filter((reference) => reference !== null),
    );
    const turnedOff = new AbortController();
    const unsubscribe = this.features.subscribe(() => {
      if (!this.features.isEnabled(CONTAINER_WORKSPACES_FEATURE))
        turnedOff.abort(new Error('Containers were turned off meanwhile.'));
    });
    const downloaded: string[] = [];
    const failed: string[] = [];
    try {
      for (const reference of references) {
        try {
          if (await this.download(reference, turnedOff.signal))
            downloaded.push(reference);
        } catch (error) {
          // Anything else is not about this image alone, such as a full disk.
          if (!(error instanceof BadGatewayException)) throw error;
          this.logger.warn(
            `Could not download the container image ${reference}: ${getErrorMessage(error.cause)}`,
          );
          failed.push(reference);
        }
      }
    } finally {
      unsubscribe();
    }
    if (failed.length > 0)
      throw new Error(
        `Not every container image could be downloaded. Downloaded: ${downloaded.length}, failed: ${failed.length}.`,
      );
    return { downloaded };
  }

  /** Whether there was something to download. */
  private download(reference: string, signal: AbortSignal) {
    return this.admission.admit('device_change', async () => {
      signal.throwIfAborted();
      if (await this.images.imageExists(reference)) return false;
      await this.disk.assertRoom();
      await this.runtime.ensureImage({ reference }, signal, () => undefined);
      return true;
    });
  }
}
