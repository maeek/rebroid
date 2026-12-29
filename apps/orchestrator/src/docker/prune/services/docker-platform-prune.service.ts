import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  resourceLabels,
  unfinishedReplacements,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { dockerStatusOf } from '../../containers/utils/workload-container-failure';
import { DockerRebroidIdentityService } from '../../containers/services/docker-rebroid-identity.service';
import type { DockerPlatformPrunePort } from '../../contracts/docker-platform-prune.port';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../../contracts/managed-runtimes.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  isRebroidContainer,
  isRebroidResource,
} from '../utils/rebroid-resource';

const stoppedStates = new Set(['created', 'exited', 'dead']);
const defaultNetworks = new Set(['bridge', 'host', 'none', 'podman']);
/** Docker and Podman name a volume like this when nobody named it. */
const unnamedVolume = /^[0-9a-f]{64}$/;
/** Already gone, or in use again. Docker answers 403 for a network in use. */
const expectedRefusals = new Set([403, 404, 409]);

/**
 * Removes what nothing uses and Rebroid does not own. No filter of an engine's
 * own prune says that: several `label!` values may spare only what carries all
 * of them. So everything is listed and removed one by one, without force, and
 * the engine refuses what is in use.
 */
@Injectable()
export class DockerPlatformPruneService implements DockerPlatformPrunePort {
  private readonly logger = new Logger(DockerPlatformPruneService.name);

  constructor(
    private readonly engine: DockerEngineService,
    private readonly rebroid: DockerRebroidIdentityService,
    @Inject(MANAGED_RUNTIMES)
    private readonly runtimes: readonly ManagedRuntimeOwner[],
  ) {}

  async pruneAll() {
    return {
      containers: await this.pruneContainers(),
      networks: await this.pruneNetworks(),
      images: await this.pruneImages(),
      volumes: await this.pruneVolumes(),
    };
  }

  /**
   * Dangling images only, also when a task asks for all unused ones: that wish
   * never reached the engine. Honouring it would also take the images that
   * stopped machines need. Those that were pulled by their digest have no tag
   * and count as dangling, so their owners name them.
   */
  async pruneImages() {
    return this.engine.mutate(async () => {
      const images = await this.engine.read(
        (abortSignal) =>
          this.engine.docker.listImages({
            filters: { dangling: ['true'] },
            abortSignal,
          }),
        'List images for clean-up',
      );
      const needed = await this.imagesInUse();
      const removed: string[] = [];
      for (const { Id, Labels, RepoDigests } of images) {
        if (
          Labels?.[resourceLabels.managed] === 'true' ||
          needed.has(Id) ||
          RepoDigests?.some((name) => needed.has(name.replace(/^.*@/, '')))
        )
          continue;
        await this.attempt(`image ${Id}`, async () => {
          await this.engine.docker.getImage(Id).remove();
          removed.push(Id);
        });
      }
      return { ImagesDeleted: removed };
    }, 'Prune Docker images');
  }

  async pruneContainers() {
    return this.engine.mutate(async () => {
      const rebroid = await this.identity();
      const containers = await this.engine.read(
        (abortSignal) =>
          this.engine.docker.listContainers({ all: true, abortSignal }),
        'List containers for clean-up',
      );
      const namesOf = ({ Names }: { Names?: string[] }) =>
        (Names ?? []).map((name) => name.replace(/^\//, ''));
      const unfinished = unfinishedReplacements(containers.flatMap(namesOf));
      const removed: string[] = [];
      for (const container of containers) {
        if (
          !stoppedStates.has(container.State) ||
          namesOf(container).some((name) => unfinished.has(name))
        )
          continue;
        await this.attempt(`container ${container.Id}`, async () => {
          const handle = this.engine.docker.getContainer(container.Id);
          const { Config } = await this.engine.read(
            () => handle.inspect(),
            'Inspect container for clean-up',
          );
          if (await isRebroidContainer(container, Config.Image, rebroid))
            return;
          await handle.remove();
          removed.push(container.Id);
        });
      }
      return { ContainersDeleted: removed };
    }, 'Prune Docker containers');
  }

  async pruneNetworks() {
    return this.engine.mutate(async () => {
      const rebroid = await this.identity();
      const networks = await this.engine.read(
        (abortSignal) => this.engine.docker.listNetworks({ abortSignal }),
        'List networks for clean-up',
      );
      const removed: string[] = [];
      for (const { Id, Name, Labels, Ingress, ConfigOnly } of networks) {
        if (
          defaultNetworks.has(Name) ||
          Ingress ||
          ConfigOnly ||
          isRebroidResource(Labels, rebroid)
        )
          continue;
        await this.attempt(`network ${Name}`, async () => {
          await this.engine.docker.getNetwork(Id).remove();
          removed.push(Name);
        });
      }
      return { NetworksDeleted: removed };
    }, 'Prune Docker networks');
  }

  /** Only unnamed volumes, as Docker's own prune does. Podman's takes named ones too. */
  async pruneVolumes() {
    return this.engine.mutate(async () => {
      const rebroid = await this.identity();
      const { Volumes } = await this.engine.read(
        (abortSignal) =>
          this.engine.docker.listVolumes({
            filters: { dangling: ['true'] },
            abortSignal,
          }),
        'List volumes for clean-up',
      );
      const removed: string[] = [];
      for (const { Name, Labels } of Volumes ?? []) {
        if (!unnamedVolume.test(Name) || isRebroidResource(Labels, rebroid))
          continue;
        await this.attempt(`volume ${Name}`, async () => {
          await this.engine.docker.getVolume(Name).remove();
          removed.push(Name);
        });
      }
      return { VolumesDeleted: removed };
    }, 'Prune Docker volumes');
  }

  /** Without it, Compose services of Rebroid without a label could not be told apart. */
  private async identity() {
    const rebroid = await this.rebroid.read({});
    if (!rebroid)
      throw new RequestRejectedError(
        'unavailable',
        "Rebroid could not find its own container, so it can't tell which resources are its own. Nothing was removed.",
      );
    return rebroid;
  }

  /** Fails when one owner cannot tell, so that nothing is removed by mistake. */
  private async imagesInUse(): Promise<ReadonlySet<string>> {
    const digests = await Promise.all(
      this.runtimes.map(async (owner) => [
        ...((await owner.imagesInUse?.()) ?? []),
      ]),
    );
    return new Set(digests.flat());
  }

  /** What the engine refuses to remove stays, and the rest goes on, as in its own prune. */
  private async attempt(what: string, remove: () => Promise<void>) {
    try {
      await remove();
    } catch (error) {
      const status = dockerStatusOf(error);
      if (status === undefined) throw error;
      if (!expectedRefusals.has(status))
        this.logger.warn(
          `Clean-up kept ${what}: ${this.engine.errorMessage(error)}`,
        );
    }
  }
}
