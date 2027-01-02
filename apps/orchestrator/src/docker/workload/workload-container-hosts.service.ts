import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import { getErrorMessage } from '../../common/error-message';
import { DockerWorkloadContainersService } from '../containers/services/docker-workload-containers.service';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../contracts/docker-hosts.port';
import type {
  DockerWorkloadContainersPort,
  HostWorkloadContainer,
  WorkloadContainerHostsPort,
} from '../contracts/docker-workload-containers.port';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../contracts/local-engine.port';
import { rebroidElsewhere } from '../utils/rebroid-elsewhere';
import { agentWorkloadContainers } from './agent-workload-containers';

/** The containers that workflows may use, of Rebroid's own host and of those behind an agent. */
@Injectable()
export class WorkloadContainerHostsService implements WorkloadContainerHostsPort {
  private readonly logger = new Logger(WorkloadContainerHostsService.name);

  constructor(
    private readonly own: DockerWorkloadContainersService,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    private readonly config: ConfigService,
  ) {}

  on(hostId: string): DockerWorkloadContainersPort {
    if (hostId === LOCAL_ENGINE_HOST) return this.own;
    return agentWorkloadContainers(
      hostId,
      () => this.hosts.remote(hostId),
      rebroidElsewhere(this.config),
    );
  }

  async list() {
    const [own, others] = await Promise.all([
      this.listOwn(),
      this.listAgents(),
    ]);
    return { containers: [...own.containers, ...others], failure: own.failure };
  }

  private async listOwn(): Promise<{
    containers: HostWorkloadContainer[];
    failure: unknown;
  }> {
    if (!this.localEngine.isInstalled())
      return { containers: [], failure: null };
    try {
      const rows = await this.own.list();
      return {
        containers: rows.map((row) => ({
          ...row,
          hostId: LOCAL_ENGINE_HOST,
          hostName: null,
        })),
        failure: null,
      };
    } catch (failure) {
      return { containers: [], failure };
    }
  }

  private async listAgents(): Promise<HostWorkloadContainer[]> {
    const hosts = await this.hosts.list();
    const lists = await Promise.all(
      hosts
        .filter(
          ({ id, state }) => id !== LOCAL_ENGINE_HOST && state === 'connected',
        )
        .map(async ({ id, name }) => {
          try {
            const rows = await this.on(id).list();
            return rows.map((row) => ({ ...row, hostId: id, hostName: name }));
          } catch (error) {
            this.logger.warn(
              `Could not list the containers of host ${id}: ${getErrorMessage(error)}`,
            );
            return [];
          }
        }),
    );
    return lists.flat();
  }
}
