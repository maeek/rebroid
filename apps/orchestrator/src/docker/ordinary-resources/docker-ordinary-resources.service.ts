import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ContainerMountInput } from '@rebroid/core/contracts/docker';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
  type EngineInspect,
  type EnginePorts,
  type EngineRef,
  type PlatformContainer,
  type InventoryVolume,
} from '@rebroid/engine-adapter/contracts';
import type Dockerode from 'dockerode';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { OperationDeadline } from '../../common/operation-deadline';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../contracts/docker-hosts.port';
import type { DockerOrdinaryResourcesPort } from '../contracts/docker-ordinary-resources.port';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../contracts/managed-runtimes.port';
import { isRebroidServiceImage } from '../egress/utils/egress-resources';
import { DockerEngineService } from '../engine/services/docker-engine.service';
import { engineRejection, localEngineFailure } from '../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS } from '../hosts/local-engine-ports';
import { isRebroidResource } from '../prune/utils/rebroid-resource';
import {
  commandRefusalOf,
  composeProjectOf,
  factsOfInspect,
  ownNameOf,
  protectionOf,
  type ContainerFacts,
  type RebroidIdentity,
} from '../utils/protected-container';
import { isServiceImageName, neededImages } from '../utils/rebroid-images';
import { withVolumeHostPaths } from '../utils/volume-host-paths';

const identityTimeoutMs = 10_000;

const refused = (message: string) =>
  new RequestRejectedError('conflict', message);

type Inspect = Dockerode.ContainerInspectInfo;
const asContainer = (inspect: EngineInspect) => inspect as unknown as Inspect;
const asVolume = (inspect: EngineInspect) =>
  inspect as unknown as Dockerode.VolumeInspectInfo;

const factsOfRow = (row: PlatformContainer): ContainerFacts => ({
  id: row.id,
  name: ownNameOf(row.names) ?? '',
  hostname: null,
  labels: row.labels,
  image: row.image,
  namespaceModes: [],
});

/** One host, with what belongs to a Rebroid there. */
interface Host {
  id: string;
  ports: EnginePorts;
  rebroid: RebroidIdentity;
  containers: PlatformContainer[];
  /** Compose projects that one of Rebroid's services is in, as an agent's on another host. */
  projects: ReadonlySet<string>;
}

@Injectable()
export class DockerOrdinaryResourcesService implements DockerOrdinaryResourcesPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly identity: DockerRebroidIdentityService,
    private readonly config: ConfigService,
    @Inject(LOCAL_ENGINE_PORTS) private readonly localPorts: EnginePorts,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(MANAGED_RUNTIMES)
    private readonly owners: readonly ManagedRuntimeOwner[],
  ) {}

  container({ hostId, id }: EngineRef) {
    return this.on(hostId, async (host) => {
      const { inspect } = await host.ports.containers.inspect({ hostId, id });
      const facts = factsOfInspect(asContainer(inspect));
      const protection = await protectionOf(
        facts,
        host.rebroid,
        async (reference) => {
          const joined = await this.find(() =>
            host.ports.containers.inspect({ hostId, id: reference }),
          );
          return joined && factsOfInspect(asContainer(joined.inspect));
        },
      );
      if (protection !== null || this.isInProject(host, facts.labels))
        throw refused(
          'This container belongs to Rebroid or to one of its machines, so an API token cannot change it here.',
        );
      return facts.id;
    });
  }

  network(ref: EngineRef) {
    return this.on(ref.hostId, async (host) => (await this.net(host, ref)).id);
  }

  unusedNetwork(ref: EngineRef) {
    return this.on(ref.hostId, async (host) => {
      const { id, name } = await this.net(host, ref);
      const isUsed = await this.someOfRebroid(
        host,
        ({ networks }) => networks.includes(name) || networks.includes(id),
      );
      if (isUsed)
        throw refused(
          'Containers of Rebroid use this network, so an API token cannot remove it.',
        );
      return id;
    });
  }

  unusedVolume(ref: EngineRef) {
    return this.on(ref.hostId, async (host) => {
      const { volume } = await host.ports.volumes.inspect(ref);
      if (await this.holdsDataOfRebroid(host, volume))
        throw refused(
          'This volume holds data of Rebroid or of one of its machines, so an API token cannot remove it.',
        );
      return volume.name;
    });
  }

  unusedImage(ref: EngineRef) {
    return this.on(ref.hostId, async (host) => {
      const { image } = await host.ports.images.inspect(ref);
      const ofRebroid = await this.containersOfRebroid(host);
      // The machines of this installation start only on its own host.
      const owners = host.id === LOCAL_ENGINE_HOST ? this.owners : [];
      const isNeeded = await neededImages(
        this.config,
        owners,
        ofRebroid.map(({ imageId }) => imageId),
      );
      const { id, labels, repoDigests, repoTags } = image;
      if (isNeeded({ id, labels, digests: repoDigests, tags: repoTags }))
        throw refused(
          'Rebroid or one of its machines uses this image, so an API token cannot remove it.',
        );
      return image.id;
    });
  }

  assertImageName(reference: string) {
    if (isServiceImageName(this.config, reference))
      throw refused(
        'Rebroid starts its own services from an image with this name, so an API token cannot pull or build it.',
      );
  }

  assertMounts(
    { hostId, id }: EngineRef,
    mounts: readonly ContainerMountInput[],
  ) {
    return this.on(hostId, async (host) => {
      const { inspect } = await host.ports.containers.inspect({ hostId, id });
      const present = asContainer(inspect).Mounts ?? [];
      const added = mounts.filter(
        ({ type, source, readOnly }) =>
          source !== null &&
          !present.some(
            ({ Type, Name, Source, RW }) =>
              Type === type &&
              (type === 'volume' ? Name : Source) === source &&
              (RW || readOnly),
          ),
      );
      const volumes = new Map<
        string,
        Awaited<ReturnType<EnginePorts['volumes']['inspect']>>
      >();
      for (const { type, source } of added) {
        if (type !== 'volume' || source === null) continue;
        // One that does not exist is created, and is nobody's yet.
        const found = await this.find(() =>
          host.ports.volumes.inspect({ hostId, id: source }),
        );
        if (found) volumes.set(source, found);
      }
      const refusal = commandRefusalOf(
        await withVolumeHostPaths(
          {
            Mounts: added.map(({ type, source, readOnly }) => ({
              Type: type,
              RW: !readOnly,
              ...(type === 'volume' ? { Name: source } : { Source: source }),
            })),
          } as Inspect,
          async (name) => {
            const found = volumes.get(name);
            return found ? asVolume(found.inspect) : null;
          },
        ),
        host.rebroid,
        host.id === LOCAL_ENGINE_HOST ? this.engine.localSocketPath : null,
      );
      if (refusal !== null)
        throw refused(
          'One of the new mounts leads to the host itself, its container engine or data of Rebroid, so an API token cannot add it. Add it in the console.',
        );
      for (const [name, { volume }] of volumes) {
        if (await this.holdsDataOfRebroid(host, volume))
          throw refused(
            `The volume ${name} holds data of Rebroid or of one of its machines, so an API token cannot mount it.`,
          );
      }
    });
  }

  private async net({ ports, ...host }: Host, ref: EngineRef) {
    const { network } = await ports.networks.inspect(ref);
    if (this.isOfRebroid({ ports, ...host }, network.labels))
      throw refused(
        'This network belongs to Rebroid, so an API token cannot change it.',
      );
    return network;
  }

  /** Reads what is Rebroid's on a host, and answers failures of its engine as its pages do. */
  private async on<T>(
    hostId: string,
    answer: (host: Host) => Promise<T>,
  ): Promise<T> {
    const isLocal = hostId === LOCAL_ENGINE_HOST;
    const ports = isLocal ? this.localPorts : this.hosts.remote(hostId).ports;
    try {
      const rebroid = isLocal
        ? await this.identity.read({
            deadline: new OperationDeadline(identityTimeoutMs),
          })
        : this.rebroidElsewhere();
      if (!rebroid)
        throw refused(
          'Rebroid cannot tell which containers are its own, so API tokens can change none.',
        );
      const containers = await ports.containers.list(hostId);
      const projects = containers
        .filter(({ image }) => isRebroidServiceImage(image))
        .map(composeProjectOf)
        .filter((project) => project !== null);
      return await answer({
        id: hostId,
        ports,
        rebroid,
        containers,
        projects: new Set(projects),
      });
    } catch (error) {
      if (isLocal) throw localEngineFailure(error);
      throw error instanceof EngineError ? engineRejection(error) : error;
    }
  }

  /** On another host there is no container of this orchestrator. Labels and images tell the rest. */
  private rebroidElsewhere(): RebroidIdentity {
    const name = this.config.getOrThrow<string>(
      'app.displaySidecar.containerName',
    );
    return { container: null, displaySidecar: { name } };
  }

  private isInProject({ projects }: Host, labels: Record<string, string>) {
    const project = composeProjectOf({ labels });
    return project !== null && projects.has(project);
  }

  private isOfRebroid(host: Host, labels: Record<string, string>) {
    return (
      isRebroidResource(labels, host.rebroid) || this.isInProject(host, labels)
    );
  }

  /** Some of its volumes have no label, such as that of an agent, so what mounts them counts too. */
  private async holdsDataOfRebroid(
    host: Host,
    { name, labels, containers }: InventoryVolume,
  ) {
    if (
      this.isOfRebroid(host, labels) ||
      host.rebroid.container?.volumes.includes(name)
    )
      return true;
    const mounting = new Set(containers.map(({ id }) => id));
    return this.someOfRebroid(host, ({ id }) => mounting.has(id));
  }

  private async containersOfRebroid(host: Host) {
    const protections = await Promise.all(
      host.containers.map(
        async (row) =>
          this.isInProject(host, row.labels) ||
          (await protectionOf(
            factsOfRow(row),
            host.rebroid,
            async () => null,
          )) !== null,
      ),
    );
    return host.containers.filter((_, index) => protections[index]);
  }

  private async someOfRebroid(
    host: Host,
    matches: (row: PlatformContainer) => boolean,
  ) {
    return (await this.containersOfRebroid(host)).some(matches);
  }

  private async find<T>(read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      if (error instanceof EngineError && error.kind === 'not-found')
        return null;
      throw error;
    }
  }
}
