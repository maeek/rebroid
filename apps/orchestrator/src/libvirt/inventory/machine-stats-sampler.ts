import {
  ConnectGetAllDomainStatsFlags,
  DomainStatsTypes,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import { abortable } from '../connection/abortable';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type { MachineStats } from '../contracts/libvirt-machine-stats';
import { domainHandle } from './handles';
import { readMachineStats } from './machine-stats';
import { formatUuid } from './uuid';

/**
 * How long a sample answers further reads of the same machine. Shorter than
 * the console's 5 s poll, so every poll of one viewer gets a new sample.
 */
export const STATS_SAMPLE_TTL_MS = 2_000;

/** Reads that arrive within this time share one libvirt call. */
export const STATS_BATCH_WINDOW_MS = 5;

const STATS =
  DomainStatsTypes.CPU_TOTAL |
  DomainStatsTypes.BALLOON |
  DomainStatsTypes.VCPU |
  DomainStatsTypes.INTERFACE |
  DomainStatsTypes.BLOCK;

/** Runs one pooled read on a host. */
export type StatsHostCall = <T>(
  hostId: HostId,
  read: (client: LibvirtClient, signal: AbortSignal) => Promise<T>,
) => Promise<T>;

/** The machines one libvirt call samples, and what it returned for each. */
interface Batch {
  uuids: Map<string, Uint8Array>;
  /** By UUID; a machine libvirt does not know has no entry. */
  result: Promise<Map<string, MachineStats | null>>;
}

interface HostSamples {
  samples: Map<string, { at: number; stats: MachineStats | null }>;
  /** The batch still taking machines; it is sent when its window ends. */
  collecting: (Batch & { add(uuid: string, bytes: Uint8Array): void }) | null;
  /** The batch whose call is running, by machine. */
  running: Map<string, Batch>;
}

/**
 * Samples machine statistics for many readers with few libvirt calls. A read
 * is answered from a sample younger than `STATS_SAMPLE_TTL_MS`, joins the
 * call that is already sampling the machine, or goes into the host's next
 * call, which samples every machine asked for within `STATS_BATCH_WINDOW_MS`
 * at once. So a host gets one call per window however many machines and
 * viewers there are, and no lookup before it.
 */
export class MachineStatsSampler {
  readonly #hosts = new Map<HostId, HostSamples>();

  constructor(
    private readonly call: StatsHostCall,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** `NotFound` for a machine libvirt does not know; null while it is not active. */
  read(
    hostId: HostId,
    uuidBytes: Uint8Array,
    signal?: AbortSignal,
  ): Promise<MachineStats | null> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const uuid = formatUuid(uuidBytes);
    const host = this.#hostOf(hostId);
    const sample = host.samples.get(uuid);
    if (sample && this.now() - sample.at < STATS_SAMPLE_TTL_MS) {
      return Promise.resolve(sample.stats);
    }
    let batch = host.running.get(uuid);
    if (!batch) {
      host.collecting ??= this.#collect(hostId, host);
      host.collecting.add(uuid, uuidBytes);
      batch = host.collecting;
    }
    const read = batch.result.then((stats) => {
      const found = stats.get(uuid);
      if (found === undefined) throw new LibvirtAdapterError('NotFound');
      return found;
    });
    return signal ? abortable(read, signal) : read;
  }

  #hostOf(hostId: HostId): HostSamples {
    let host = this.#hosts.get(hostId);
    if (!host) {
      host = { samples: new Map(), collecting: null, running: new Map() };
      this.#hosts.set(hostId, host);
    }
    return host;
  }

  #collect(
    hostId: HostId,
    host: HostSamples,
  ): NonNullable<HostSamples['collecting']> {
    const uuids = new Map<string, Uint8Array>();
    const result = new Promise<Map<string, MachineStats | null>>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          host.collecting = null;
          for (const uuid of uuids.keys()) host.running.set(uuid, batch);
          this.#sample(hostId, uuids)
            .then((stats) => {
              const at = this.now();
              for (const [uuid, sample] of host.samples) {
                if (at - sample.at >= STATS_SAMPLE_TTL_MS) {
                  host.samples.delete(uuid);
                }
              }
              for (const [uuid, value] of stats) {
                host.samples.set(uuid, { at, stats: value });
              }
              resolve(stats);
            }, reject)
            .finally(() => {
              for (const uuid of uuids.keys()) {
                if (host.running.get(uuid) === batch) host.running.delete(uuid);
              }
            });
        }, STATS_BATCH_WINDOW_MS);
        timer.unref?.();
      },
    );
    // Every reader may have stopped waiting by the time the call fails.
    result.catch(() => undefined);
    const batch = {
      uuids,
      result,
      add: (uuid: string, bytes: Uint8Array) => {
        uuids.set(uuid, bytes);
      },
    };
    return batch;
  }

  async #sample(
    hostId: HostId,
    uuids: ReadonlyMap<string, Uint8Array>,
  ): Promise<Map<string, MachineStats | null>> {
    const { retStats } = await this.call(hostId, (client, signal) =>
      client.connectGetAllDomainStats(
        {
          doms: [...uuids.values()].map(domainHandle),
          stats: STATS,
          flags: ConnectGetAllDomainStatsFlags.NOWAIT,
        },
        { signal },
      ),
    );
    const sampledAtMs = Date.now();
    const stats = new Map<string, MachineStats | null>();
    for (const record of retStats) {
      stats.set(
        formatUuid(record.dom.uuid),
        readMachineStats(record.params, sampledAtMs),
      );
    }
    return stats;
  }
}
