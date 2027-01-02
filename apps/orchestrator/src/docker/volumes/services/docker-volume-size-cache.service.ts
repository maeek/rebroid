import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import { In, Not, Repository } from 'typeorm';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../../../host-agents/contracts/host-agents.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../contracts/docker-hosts.port';
import type { DockerVolumeSizesPort } from '../../contracts/docker-volume-sizes.port';
import { engineRejection, localEngineFailure } from '../../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS } from '../../hosts/local-engine-ports';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { HostVolumeSizes, type MeasuredEngine } from './host-volume-sizes';

/** The measured sizes of the volumes of each Docker host. */
@Injectable()
export class DockerVolumeSizeCacheService
  implements DockerVolumeSizesPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly perHost = new Map<string, HostVolumeSizes>();
  private unsubscribe?: () => void;

  constructor(
    @InjectRepository(DockerVolumeSize)
    private readonly sizes: Repository<DockerVolumeSize>,
    @Inject(LOCAL_ENGINE_PORTS)
    private readonly local: Pick<EnginePorts, 'volumes'>,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(HOST_AGENTS)
    private readonly agents: Pick<HostAgentsPort, 'hosts' | 'subscribeHosts'>,
  ) {}

  onApplicationBootstrap() {
    this.unsubscribe = this.agents.subscribeHosts(
      () => void this.forgetRemovedHosts(),
    );
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    for (const host of this.perHost.values()) host.stop();
  }

  of(hostId: string): HostVolumeSizes {
    const known = this.perHost.get(hostId);
    if (known) return known;
    const host = new HostVolumeSizes(hostId, this.sizes, this.engineOf(hostId));
    this.perHost.set(hostId, host);
    return host;
  }

  private engineOf(hostId: string): MeasuredEngine {
    if (hostId === LOCAL_ENGINE_HOST)
      return {
        listVolumes: () => this.local.volumes.list(hostId),
        measure: (names, signal) =>
          this.local.volumes.measureSizes(hostId, names, signal),
        unableCode: 'volume_helper_unavailable',
        rejectionOf: localEngineFailure,
      };
    // Looked up for each call, because an agent comes and goes.
    return {
      listVolumes: async () =>
        this.hosts.remote(hostId).inventory.listVolumes(),
      measure: async (names, signal) =>
        this.hosts
          .remote(hostId)
          .ports.volumes.measureSizes(hostId, names, signal),
      unableCode: 'agent_container_unknown',
      rejectionOf: (error) =>
        error instanceof EngineError ? engineRejection(error) : error,
    };
  }

  /** None are listed while the agents are turned off, and their sizes stay. */
  private async forgetRemovedHosts() {
    const ids = this.agents.hosts().map(({ id }) => id);
    if (ids.length === 0) return;
    const kept = new Set([LOCAL_ENGINE_HOST, ...ids]);
    for (const [id, host] of this.perHost) {
      if (kept.has(id)) continue;
      this.perHost.delete(id);
      host.stop();
    }
    await this.sizes.delete({ hostId: Not(In([...kept])) });
  }
}
