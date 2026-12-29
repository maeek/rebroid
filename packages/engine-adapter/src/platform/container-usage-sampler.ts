import type { RunningContainerUsage } from '../contracts/platform';
import type { LocalEngine } from '../engine/local-engine';
import {
  calculateContainerBlockUsageBytes,
  calculateContainerCpuUsagePercent,
  calculateContainerMemoryUsageBytes,
  calculateContainerNetworkUsageBytes,
  type ContainerCpuSample,
} from '../mapping/container-usage';

/** Everything the engine measures. Its id is what was asked for. */
export type ContainerUsageSample = Omit<RunningContainerUsage, 'id'>;

const freshnessMs = 5_000;
/** How many containers are remembered, and so how many are worth reading in turn. */
export const maxContainers = 256;
/** An older baseline would report an average over a long window, so it is primed again. */
const baselineMaxAgeMs = 60_000;
const fullId = /^[a-f0-9]{64}$/;

/** Sets the newest entry and drops the oldest one when there are too many. */
const remember = <T>(entries: Map<string, T>, id: string, value: T) => {
  entries.delete(id);
  if (entries.size >= maxContainers) {
    const oldest = entries.keys().next();
    if (!oldest.done) entries.delete(oldest.value);
  }
  entries.set(id, value);
};

/**
 * Samples what containers use. Its readers share a sample while it is fresh, and
 * only the first sample of a container waits for the engine to measure the CPU.
 */
export class ContainerUsageSampler {
  private readonly pending = new Map<string, Promise<ContainerUsageSample>>();
  private readonly samples = new Map<
    string,
    { expiresAt: number; value: ContainerUsageSample }
  >();
  /** The last raw CPU counters per full container id, the baseline for one-shot samples. */
  private readonly baselines = new Map<
    string,
    { sample: ContainerCpuSample; takenAt: number }
  >();

  constructor(
    private readonly engine: Pick<LocalEngine, 'docker' | 'readStats'>,
  ) {}

  /** The last sample while it is fresh. */
  fresh(containerId: string): ContainerUsageSample | undefined {
    const sample = this.samples.get(containerId);
    return sample && sample.expiresAt > performance.now()
      ? sample.value
      : undefined;
  }

  read(containerId: string): Promise<ContainerUsageSample> {
    // A name or short id may resolve to a different container on the next read.
    if (!fullId.test(containerId)) return this.collect(containerId);
    const fresh = this.fresh(containerId);
    if (fresh) return Promise.resolve(fresh);
    this.samples.delete(containerId);

    const pending = this.pending.get(containerId);
    if (pending) return pending;
    const request = this.collect(containerId)
      .then((value) => {
        remember(this.samples, containerId, {
          expiresAt: performance.now() + freshnessMs,
          value,
        });
        return value;
      })
      .finally(() => this.pending.delete(containerId));
    this.pending.set(containerId, request);
    return request;
  }

  private async collect(containerId: string): Promise<ContainerUsageSample> {
    const recorded = this.baselines.get(containerId);
    const baseline =
      recorded && performance.now() - recorded.takenAt < baselineMaxAgeMs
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
    if (fullId.test(containerId))
      remember(this.baselines, containerId, {
        sample: { cpu_stats: stats.cpu_stats },
        takenAt: performance.now(),
      });

    const network = calculateContainerNetworkUsageBytes(stats);
    const block = calculateContainerBlockUsageBytes(stats);
    return {
      cpuUsagePercent: calculateContainerCpuUsagePercent(stats, baseline),
      memoryUsageBytes: calculateContainerMemoryUsageBytes(stats),
      memoryLimitBytes: stats.memory_stats?.limit ?? null,
      networkRxBytes: network.rxBytes,
      networkTxBytes: network.txBytes,
      blockReadBytes: block.readBytes,
      blockWrittenBytes: block.writtenBytes,
      collectedAt: new Date().toISOString(),
    };
  }
}
