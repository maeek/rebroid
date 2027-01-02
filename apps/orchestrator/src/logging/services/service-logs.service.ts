import { maxServiceLogTail } from '@rebroid/core/logging/service-log-tail';
import {
  type ServiceLogEntry,
  type ServiceLogs,
} from '@rebroid/core/contracts/logging';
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
import { readEngine } from '../../docker/contracts/engine-read';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../../docker/contracts/local-engine.port';
import type { ContainerLogEntry } from '../../docker/docker.types';
import { resolveServiceLogSources } from '../utils/service-log-sources';

const defaultServiceLogTail = 500;

type SourceRead = {
  source: { containerId: string };
  entries: readonly ContainerLogEntry[];
};

/**
 * The newest `limit` lines across the sources, oldest first. Each source is already in time order,
 * so this walks them back from their newest line instead of sorting every line read. Lines with
 * the same time keep the order of their sources.
 */
export const mergeNewest = (
  reads: readonly SourceRead[],
  limit: number,
): ServiceLogEntry[] => {
  const cursors = reads.map((read) => read.entries.length - 1);
  const merged: ServiceLogEntry[] = [];
  while (merged.length < limit) {
    let pick = -1;
    let newest = '';
    for (let index = reads.length - 1; index >= 0; index -= 1) {
      const cursor = cursors[index];
      if (cursor < 0) continue;
      const timestamp = reads[index].entries[cursor].timestamp ?? '';
      if (pick === -1 || timestamp > newest) {
        pick = index;
        newest = timestamp;
      }
    }
    if (pick === -1) break;
    const entry = reads[pick].entries[cursors[pick]];
    cursors[pick] -= 1;
    merged.push({
      containerId: reads[pick].source.containerId,
      stream: entry.stream,
      timestamp: entry.timestamp,
      text: entry.text,
    });
  }
  return merged.reverse();
};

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
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    @Optional() @Inject(SERVICE_LOG_HOSTNAME) ownHostname?: string,
  ) {
    this.ownHostname = ownHostname ?? hostname();
  }

  async read(
    tail = defaultServiceLogTail,
    sinceSeconds?: number,
  ): Promise<ServiceLogs> {
    const lines = Math.min(tail, maxServiceLogTail);
    const { data, unavailable } = await readEngine(this.localEngine, () =>
      Promise.all([
        this.containers.listPlatformContainers(),
        this.egressAdapterNames(),
      ]),
    );
    const [containers, egressAdapterNames] = data ?? [[], []];
    const sources = resolveServiceLogSources(containers, {
      ownHostname: this.ownHostname,
      egressAdapterNames,
    });
    const reads = await Promise.all(
      sources.map(async (source) => {
        try {
          const entries = await this.containers.getServiceContainerLogEntries(
            source.containerId,
            lines,
            sinceSeconds,
          );
          return { source, available: true, entries };
        } catch (error) {
          this.logger.warn('Could not read a service container log.', {
            container: source.containerName,
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
          return { source, available: false, entries: [] };
        }
      }),
    );
    return {
      collectedAt: new Date().toISOString(),
      sources: reads.map(({ source, available }) => ({
        ...source,
        available,
      })),
      entries: mergeNewest(reads, lines),
      ...(unavailable && { unavailable }),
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
