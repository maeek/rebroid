import { Injectable } from '@nestjs/common';
import { waitForOperation } from '../../../common/wait-for-operation';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  ContainerResourceUsage,
  ManagedContainerResourceSample,
  ManagedContainerSummary,
} from '../../docker.types';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import {
  calculateContainerCpuUsagePercent,
  calculateContainerMemoryUsageBytes,
  calculateContainerNetworkUsageBytes,
  type ContainerCpuSample,
} from '../../utils/docker-runtime.utils';
import type { DockerResourceRuntimePort } from '../../contracts/docker-resource-runtime.port';
import {
  androidKind,
  belongsTo,
  resourceLabels,
} from '../../contracts/resource-labels';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';

const STATS_FRESHNESS_MS = 5_000;
const MAX_CACHED_STATS = 256;
const STATS_SWEEP_CONCURRENCY = 4;
const STATS_SWEEP_TIMEOUT_MS = 7_000;
/** An older baseline would report an average over a long window, so it is primed again. */
const CPU_BASELINE_MAX_AGE_MS = 60_000;

type HostCapacity = Awaited<
  ReturnType<DockerResourceRuntimePort['hostCapacity']>
>;

@Injectable()
export class DockerResourceRuntimeService implements DockerResourceRuntimePort {
  private readonly pendingStats = new Map<
    string,
    Promise<ContainerResourceUsage>
  >();
  private readonly stats = new Map<
    string,
    { expiresAt: number; value: ContainerResourceUsage }
  >();
  /** The last raw CPU counters per full container ID, the baseline for one-shot samples. */
  private readonly cpuBaselines = new Map<
    string,
    { sample: ContainerCpuSample; takenAt: number }
  >();
  private readonly lastSweepAttempt = new Map<string, number>();
  private sweepAttempt = 0;
  private capacityRequest?: Promise<HostCapacity>;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly inventory: DockerInventoryService,
  ) {}

  get inventoryRevision() {
    return this.engine.currentInventoryRevision;
  }

  async engineSummary() {
    const info = await this.engine.readForPage(() => this.engine.info());
    return {
      id: info.ID,
      name: info.Name,
      serverVersion: info.ServerVersion,
      operatingSystem: info.OperatingSystem,
      dockerRootDir: info.DockerRootDir,
      cgroupVersion: info.CgroupVersion,
      cgroupDriver: info.CgroupDriver,
      kernelVersion: info.KernelVersion,
      securityOptions: info.SecurityOptions ?? [],
    };
  }

  hostCapacity() {
    this.capacityRequest ??= this.collectHostCapacity().catch(
      (error: unknown) => {
        this.capacityRequest = undefined;
        throw error;
      },
    );
    return this.capacityRequest;
  }

  private async collectHostCapacity() {
    const info = await this.engine.readForPage(() => this.engine.info());

    return {
      memoryBytes: typeof info.MemTotal === 'number' ? info.MemTotal : null,
      cpuCores: typeof info.NCPU === 'number' ? info.NCPU : null,
      dockerRootDir:
        typeof info.DockerRootDir === 'string' && info.DockerRootDir.trim()
          ? info.DockerRootDir
          : null,
    };
  }

  /**
   * Creates the persistent app volume if it does not exist already.
   */
  async createVolume(
    applicationId: string,
    volumeName: string,
    profileName?: string | null,
  ) {
    const existing = await this.findVolumeByName(volumeName, applicationId);
    if (existing) {
      return existing;
    }

    try {
      return await this.engine.mutate(
        () =>
          this.engine.docker.createVolume({
            Name: volumeName,
            Labels: {
              ...this.engine.labels(
                { kind: androidKind, id: applicationId },
                'volume',
              ),
              ...(profileName ? { [resourceLabels.profile]: profileName } : {}),
            },
          }),
        `Create volume ${volumeName}`,
        { resources: [dockerResource.volume(volumeName)] },
      );
    } catch (error) {
      if (!this.engine.isResourceAlreadyExists(error)) {
        throw error;
      }

      const duplicate = await this.findVolumeByName(volumeName, applicationId);
      if (duplicate) {
        return duplicate;
      }

      throw error;
    }
  }

  async removeVolume(volumeName: string) {
    try {
      await this.engine.mutate(
        async () => {
          // A running volume helper keeps the volume in use until it exits.
          await this.engine.volumeHolds.released(volumeName);
          await this.engine.docker.getVolume(volumeName).remove();
        },
        `Remove volume ${volumeName}`,
        { resources: [dockerResource.volume(volumeName)] },
      );
    } catch (error) {
      if (!this.engine.isDockerNotFound(error)) {
        throw error;
      }
    }
  }

  async inspectVolume(volumeName: string) {
    try {
      return await this.engine.read(
        (signal) =>
          this.engine.docker
            .getVolume(volumeName)
            .inspect({ abortSignal: signal }),
        `Inspect volume ${volumeName}`,
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) {
        return null;
      }

      throw error;
    }
  }

  listManagedContainers() {
    return this.engine.readForPage(() =>
      this.inventory.listManagedContainers(),
    );
  }

  getContainerResourceUsage(
    containerId: string,
  ): Promise<ContainerResourceUsage> {
    // A name or short ID may resolve to a different container on the next read.
    if (!/^[a-f0-9]{64}$/.test(containerId))
      return this.collectStats(containerId);
    const cached = this.stats.get(containerId);
    if (cached && cached.expiresAt > performance.now())
      return Promise.resolve(cached.value);
    this.stats.delete(containerId);

    const pending = this.pendingStats.get(containerId);
    if (pending) return pending;
    const request = this.collectStats(containerId)
      .then((value) => {
        if (this.stats.size >= MAX_CACHED_STATS) {
          const oldest = this.stats.keys().next();
          if (!oldest.done) this.stats.delete(oldest.value);
        }
        this.stats.set(containerId, {
          expiresAt: performance.now() + STATS_FRESHNESS_MS,
          value,
        });
        return value;
      })
      .finally(() => this.pendingStats.delete(containerId));
    this.pendingStats.set(containerId, request);
    return request;
  }

  private async collectStats(
    containerId: string,
  ): Promise<ContainerResourceUsage> {
    const recorded = this.cpuBaselines.get(containerId);
    const baseline =
      recorded && performance.now() - recorded.takenAt < CPU_BASELINE_MAX_AGE_MS
        ? recorded.sample
        : undefined;
    const stats = await this.engine.readStats((abortSignal) => {
      // Without one-shot, Docker primes two collection cycles (about 1-2 s) per
      // call. Only the first sample of a container pays that to seed a CPU baseline.
      // Dockerode forwards abortSignal but its published stats overload omits it.
      const options = {
        stream: false as const,
        ...(baseline ? { 'one-shot': true } : {}),
        abortSignal,
      };
      return this.engine.docker.getContainer(containerId).stats(options);
    });
    const networkUsage = calculateContainerNetworkUsageBytes(stats);
    if (/^[a-f0-9]{64}$/.test(containerId)) {
      this.cpuBaselines.delete(containerId);
      if (this.cpuBaselines.size >= MAX_CACHED_STATS) {
        const oldest = this.cpuBaselines.keys().next();
        if (!oldest.done) this.cpuBaselines.delete(oldest.value);
      }
      this.cpuBaselines.set(containerId, {
        sample: { cpu_stats: stats.cpu_stats },
        takenAt: performance.now(),
      });
    }

    return {
      cpuUsagePercent: calculateContainerCpuUsagePercent(stats, baseline),
      memoryUsageBytes: calculateContainerMemoryUsageBytes(stats),
      memoryLimitBytes: stats.memory_stats?.limit ?? null,
      networkRxBytes: networkUsage.rxBytes,
      networkTxBytes: networkUsage.txBytes,
      collectedAt: new Date().toISOString(),
    };
  }

  /**
   * Aggregates CPU and memory usage across currently running managed containers.
   * Returns the samples available before the sweep deadline and their coverage.
   */
  async getManagedContainerResourceUsage(
    containers: ManagedContainerSummary[],
  ) {
    const totals: ManagedContainerResourceSample = {
      cpuUsagePercent: 0,
      memoryUsageBytes: 0,
      collectedAt: null,
      sampledContainers: 0,
    };
    const addSample = (sample: ContainerResourceUsage) => {
      totals.cpuUsagePercent += sample.cpuUsagePercent;
      totals.memoryUsageBytes += sample.memoryUsageBytes;
      totals.sampledContainers += 1;
      if (!totals.collectedAt || sample.collectedAt < totals.collectedAt) {
        totals.collectedAt = sample.collectedAt;
      }
    };
    const now = performance.now();
    const remaining: ManagedContainerSummary[] = [];
    const runningIds = new Set<string>();
    for (const container of containers) {
      if (container.state !== 'running') continue;
      runningIds.add(container.id);
      const cached = this.stats.get(container.id);
      if (cached && cached.expiresAt > now) addSample(cached.value);
      else remaining.push(container);
    }
    for (const id of this.lastSweepAttempt.keys()) {
      if (!runningIds.has(id)) this.lastSweepAttempt.delete(id);
    }
    // Timeouts also consume a turn, so repeatedly slow rows cannot starve later rows.
    remaining.sort(
      (a, b) =>
        (this.lastSweepAttempt.get(a.id) ?? 0) -
        (this.lastSweepAttempt.get(b.id) ?? 0),
    );
    const containersToSample = remaining.values();
    const signal = AbortSignal.timeout(STATS_SWEEP_TIMEOUT_MS);

    const sampleContainers = async () => {
      for (const container of containersToSample) {
        if (signal.aborted) return;
        this.lastSweepAttempt.set(container.id, ++this.sweepAttempt);
        try {
          const sample = await waitForOperation(
            this.getContainerResourceUsage(container.id),
            signal,
          );
          addSample(sample);
        } catch {
          // Docker diagnostics record failed reads. Coverage accounts for missing samples.
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(STATS_SWEEP_CONCURRENCY, remaining.length) },
        sampleContainers,
      ),
    );

    return totals;
  }

  /** Finds the app's volume, refusing one that belongs to another app so data is never shared. */
  private async findVolumeByName(name: string, applicationId: string) {
    const volumes = await this.engine.read(
      (signal) =>
        this.engine.docker.listVolumes({
          abortSignal: signal,
          filters: { name: [name] },
        }),
      `List volumes while finding ${name}`,
    );
    const volume = volumes.Volumes?.find((item) => item.Name === name);
    if (!volume) return undefined;
    if (!belongsTo(volume.Labels, { kind: androidKind, id: applicationId })) {
      throw new RequestRejectedError(
        'conflict',
        `Docker volume ${name} is not managed by this application. Remove or rename it before using this profile.`,
      );
    }
    return this.engine.docker.getVolume(volume.Name);
  }
}
