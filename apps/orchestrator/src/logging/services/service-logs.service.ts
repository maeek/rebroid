import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { hostname } from 'node:os';
import {
  DOCKER_EGRESS_ADAPTER,
  type DockerEgressAdapterPort,
} from '../../docker/contracts/docker-egress-adapter.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../docker/contracts/docker-platform-containers.port';
import {
  maxServiceLogTail,
  type ServiceLogsDto,
} from '../dto/service-logs.dto';
import { resolveServiceLogSources } from '../utils/service-log-sources';

const defaultServiceLogTail = 500;

const SERVICE_LOG_HOSTNAME = Symbol('SERVICE_LOG_HOSTNAME');

/**
 * Reads the Docker logs of Rebroid's own service containers and merges them by time, for the
 * administrator's log browser. Each line stays as the service wrote it.
 */
@Injectable()
export class ServiceLogsService {
  private readonly logger = new Logger(ServiceLogsService.name);
  private readonly ownHostname: string;

  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_EGRESS_ADAPTER)
    private readonly egressAdapters: DockerEgressAdapterPort,
    @Optional() @Inject(SERVICE_LOG_HOSTNAME) ownHostname?: string,
  ) {
    this.ownHostname = ownHostname ?? hostname();
  }

  async read(
    tail = defaultServiceLogTail,
    sinceSeconds?: number,
  ): Promise<ServiceLogsDto> {
    const lines = Math.min(tail, maxServiceLogTail);
    const [containers, egressAdapterNames] = await Promise.all([
      this.containers.listPlatformContainers(),
      this.egressAdapterNames(),
    ]);
    const sources = resolveServiceLogSources(containers, {
      ownHostname: this.ownHostname,
      egressAdapterNames,
    });
    const reads = await Promise.all(
      sources.map(async (source) => {
        try {
          const log = await this.containers.getPlatformContainerLogs(
            source.containerId,
            lines,
            sinceSeconds,
          );
          return { source, available: true, entries: log.entries };
        } catch (error) {
          this.logger.warn('Could not read a service container log.', {
            container: source.containerName,
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
          return { source, available: false, entries: [] };
        }
      }),
    );
    const entries = reads
      .flatMap(({ source, entries }) =>
        entries.map((entry) => ({
          containerId: source.containerId,
          stream: entry.stream,
          timestamp: entry.timestamp,
          text: entry.text,
        })),
      )
      .map((entry, order) => ({ entry, order }))
      .sort(
        (a, b) =>
          (a.entry.timestamp ?? '').localeCompare(b.entry.timestamp ?? '') ||
          a.order - b.order,
      )
      .map(({ entry }) => entry);
    return {
      collectedAt: new Date().toISOString(),
      sources: reads.map(({ source, available }) => ({
        ...source,
        available,
      })),
      entries: entries.slice(-lines),
    };
  }

  /** Egress gateways are optional; without them, or when Docker cannot list them, there are none. */
  private async egressAdapterNames() {
    try {
      const gatewayIds = await this.egressAdapters.listAdapterGatewayIds();
      return gatewayIds.map((id) =>
        this.egressAdapters.adapterContainerName(id),
      );
    } catch {
      return [];
    }
  }
}
