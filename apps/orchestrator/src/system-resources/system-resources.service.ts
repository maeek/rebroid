import { Inject, Injectable, Logger } from '@nestjs/common';
import { statfs } from 'node:fs/promises';
import { getErrorMessage } from '../common/error-message';
import {
  DOCKER_RESOURCE_RUNTIME,
  type DockerResourceRuntimePort,
} from '../docker/contracts/docker-resource-runtime.port';
import { readEngine } from '../docker/contracts/engine-read';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../docker/contracts/local-engine.port';

const unknownCapacity = {
  memoryBytes: null,
  cpuCores: null,
  dockerRootDir: null,
};

@Injectable()
export class SystemResourcesService {
  private readonly logger = new Logger(SystemResourcesService.name);
  private usageRequest?: {
    revision: number;
    result: ReturnType<SystemResourcesService['collectUsage']>;
  };
  private dockerRootStatfsWarningShown = false;

  constructor(
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly docker: DockerResourceRuntimePort,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
  ) {}

  /**
   * Aggregates managed container counts and live resource usage.
   */
  async getUsage(): ReturnType<SystemResourcesService['collectUsage']> {
    const revision = this.docker.inventoryRevision;
    const existing = this.usageRequest;
    if (existing && existing.revision === revision) return existing.result;
    if (existing) {
      // Finish the old sweep before admitting a replacement to the Docker read queue.
      await existing.result.catch(() => undefined);
      return this.getUsage();
    }
    const result = this.collectUsage().finally(() => {
      if (this.usageRequest?.result === result) this.usageRequest = undefined;
    });
    this.usageRequest = { revision, result };
    return result;
  }

  private async collectUsage() {
    // Read apart: the capacity stays known while the engine does not answer.
    const [capacity, inventory] = await Promise.all([
      readEngine(this.localEngine, () => this.docker.hostCapacity()),
      readEngine(this.localEngine, () => this.docker.listManagedContainers()),
    ]);
    const hostCapacity = capacity.data ?? unknownCapacity;
    const containers = inventory.data ?? [];
    const unavailable = inventory.unavailable ?? capacity.unavailable;
    const running = containers.filter(
      (container) => container.state === 'running',
    ).length;
    const [managedContainerResourceUsage, dockerRootAvailableBytes] =
      await Promise.all([
        this.getManagedContainerResourceUsage(containers),
        this.getAvailableBytes(hostCapacity.dockerRootDir),
      ]);

    return {
      hostMemoryBytes: hostCapacity.memoryBytes,
      hostCpuCores: hostCapacity.cpuCores,
      dockerRootAvailableBytes,
      containersTotal: containers.length,
      containersRunning: running,
      containersStopped: containers.length - running,
      managedContainersCpuUsagePercent:
        managedContainerResourceUsage.cpuUsagePercent,
      managedContainersMemoryUsageBytes:
        managedContainerResourceUsage.memoryUsageBytes,
      containerStatsCollectedAt: managedContainerResourceUsage.collectedAt,
      containerStatsSampled: managedContainerResourceUsage.sampledContainers,
      containers,
      ...(unavailable && { unavailable }),
    };
  }

  async getCapacity() {
    const { data = unknownCapacity, unavailable } = await readEngine(
      this.localEngine,
      () => this.docker.hostCapacity(),
    );

    return {
      hostMemoryBytes: data.memoryBytes,
      hostCpuCores: data.cpuCores,
      ...(unavailable && { unavailable }),
    };
  }

  private async getAvailableBytes(path: string | null) {
    if (!path) {
      return null;
    }

    try {
      const stats = await statfs(path);
      return stats.bavail * stats.bsize;
    } catch (error) {
      if (!this.dockerRootStatfsWarningShown) {
        this.dockerRootStatfsWarningShown = true;
        this.logger.warn(
          `Unable to collect available Docker root storage: ${getErrorMessage(error)}`,
        );
      }
      return null;
    }
  }

  /**
   * Falls back to zeroed stats when Docker refuses runtime metrics collection.
   */
  private async getManagedContainerResourceUsage(
    containers: Awaited<
      ReturnType<DockerResourceRuntimePort['listManagedContainers']>
    >,
  ) {
    try {
      return await this.docker.getManagedContainerResourceUsage(containers);
    } catch (error) {
      this.logger.warn(
        `Unable to collect managed container stats: ${getErrorMessage(error)}`,
      );
      return {
        cpuUsagePercent: 0,
        memoryUsageBytes: 0,
        collectedAt: null,
        sampledContainers: 0,
      };
    }
  }
}
