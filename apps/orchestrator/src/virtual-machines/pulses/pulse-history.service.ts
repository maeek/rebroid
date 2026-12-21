import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
} from '../../libvirt/contracts/libvirt-inventory.port';
import type { HostResources } from '../../libvirt/contracts/libvirt-host-resources';
import type { MachineStats } from '../../libvirt/contracts/libvirt-machine-stats';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { PULSE_STEP_MS, PulseRing, type PulseSample } from './pulse-ring';

/** How long a host keeps being sampled after its charts were last on screen. */
export const PULSE_LINGER_MS = 2 * 60_000;
/** The longest one host's sample may take before it is given up until the next step. */
const SAMPLE_TIMEOUT_MS = 4_000;
/** A sample this recent answers a reader without a new libvirt call. */
const FRESH_MS = PULSE_STEP_MS - 1_000;

export interface PulseRequest {
  machines: readonly { hostId: string; uuid: string; history?: boolean }[];
  hosts?: readonly { hostId: string; history?: boolean }[];
}

const machineKey = (hostId: string, uuid: string) => `${hostId}/${uuid}`;

const machineSample = (stats: MachineStats): PulseSample | null => {
  if (stats.cpuTimeNs === null || !stats.vcpus) return null;
  return {
    at: stats.sampledAtMs,
    busy: stats.cpuTimeNs / 1e6,
    capacity: stats.sampledAtMs * stats.vcpus,
    memoryUsedBytes: stats.memory.usedBytes ?? stats.memory.residentBytes,
    memoryTotalBytes:
      stats.memory.availableBytes ??
      stats.memory.maximumBytes ??
      stats.memory.currentBytes,
  };
};

const hostSample = ({
  collectedAt,
  cpu,
  memory,
}: HostResources): PulseSample => {
  const busy = cpu.userNs + cpu.kernelNs + cpu.iowaitNs;
  const used =
    memory.totalKib - memory.freeKib - memory.buffersKib - memory.cachedKib;
  return {
    at: collectedAt.getTime(),
    busy: busy / 1e6,
    capacity: (busy + cpu.idleNs) / 1e6,
    memoryUsedBytes: Math.max(0, used) * 1024,
    memoryTotalBytes: memory.totalKib * 1024,
  };
};

/**
 * The last two minutes of CPU and memory of every machine and host someone
 * is looking at, so a chart opens already drawn.
 *
 * Readers never call libvirt themselves: one timer samples each host that is
 * of interest every five seconds, all its active machines in one call, and
 * readers get the stored points. A host stays of interest for two minutes
 * after its charts were last read, and for as long as one of its machines has
 * a console open. With no interest the timer finds nothing to do.
 */
@Injectable()
export class PulseHistoryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PulseHistoryService.name);
  private readonly machines = new Map<string, PulseRing>();
  private readonly hosts = new Map<string, PulseRing>();
  /** When each host's machine charts, or its own chart, were last read. */
  private readonly machineInterest = new Map<string, number>();
  private readonly hostInterest = new Map<string, number>();
  /** Samples under way, by host, so readers and the timer share them. */
  private readonly inFlight = new Map<string, Promise<void>>();
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    private readonly model: InventoryReadModel,
    private readonly consoles: ConsoleSessionService,
    @Inject(LIBVIRT_INVENTORY) private readonly inventory: LibvirtInventoryPort,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), PULSE_STEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Adds a sample read for another purpose, such as a machine's own page. */
  recordMachine(hostId: string, uuid: string, stats: MachineStats | null) {
    const key = machineKey(hostId, uuid);
    if (!stats) {
      this.machines.delete(key);
      return;
    }
    const sample = machineSample(stats);
    if (sample) this.ringOf(this.machines, key).push(sample);
  }

  /**
   * The stored points of the machines and hosts asked for. Machines the
   * caller may not see are left out, and hosts unless the caller sees every
   * machine. A host read for the first time is sampled before answering.
   */
  async read(caller: Caller, request: PulseRequest, now = Date.now()) {
    const machines = request.machines.filter((ref) =>
      this.model.isVisible(caller, ref),
    );
    const hosts = caller.scope === 'all' ? (request.hosts ?? []) : [];
    for (const { hostId } of machines) this.machineInterest.set(hostId, now);
    for (const { hostId } of hosts) this.hostInterest.set(hostId, now);

    const cold = new Set<string>();
    for (const { hostId, uuid } of machines) {
      const ring = this.machines.get(machineKey(hostId, uuid));
      if (!ring || now - ring.sampledAt > PULSE_STEP_MS * 2) cold.add(hostId);
    }
    await Promise.all([
      ...[...cold].map((hostId) => this.sampleMachines(hostId)),
      ...hosts
        .filter(({ hostId }) => {
          const ring = this.hosts.get(hostId);
          return !ring || now - ring.sampledAt > PULSE_STEP_MS * 2;
        })
        .map(({ hostId }) => this.sampleHost(hostId)),
    ]);

    const at = Date.now();
    return {
      machines: machines.map(({ hostId, uuid, history }) => ({
        hostId,
        uuid,
        ...this.pulseOf(
          this.machines.get(machineKey(hostId, uuid)),
          history,
          at,
        ),
      })),
      hosts: hosts.map(({ hostId, history }) => ({
        hostId,
        ...this.pulseOf(this.hosts.get(hostId), history, at),
      })),
    };
  }

  /** One step: samples every host of interest, then forgets what nobody watches. */
  async tick(now = Date.now()) {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const consoleMachines = new Map<string, string[]>();
      for (const { hostId, uuid } of this.consoles.openMachines()) {
        consoleMachines.set(hostId, [
          ...(consoleMachines.get(hostId) ?? []),
          uuid,
        ]);
      }
      const work: Promise<void>[] = [];
      for (const [hostId, last] of this.machineInterest) {
        if (now - last > PULSE_LINGER_MS) this.machineInterest.delete(hostId);
        else work.push(this.sampleMachines(hostId));
      }
      for (const [hostId, uuids] of consoleMachines) {
        if (!this.machineInterest.has(hostId)) {
          work.push(this.sampleMachines(hostId, uuids));
        }
      }
      for (const [hostId, last] of this.hostInterest) {
        if (now - last > PULSE_LINGER_MS) this.hostInterest.delete(hostId);
        else work.push(this.sampleHost(hostId));
      }
      await Promise.all(work);
      this.prune(now, consoleMachines);
    } finally {
      this.ticking = false;
    }
  }

  /** Rings nobody reads any more are dropped, so memory follows what is watched. */
  private prune(now: number, consoleMachines: Map<string, string[]>) {
    for (const [key, ring] of this.machines) {
      const hostId = key.slice(0, key.lastIndexOf('/'));
      const watched =
        this.machineInterest.has(hostId) ||
        consoleMachines.get(hostId)?.includes(key.slice(hostId.length + 1));
      if (!watched || now - ring.sampledAt > PULSE_LINGER_MS) {
        this.machines.delete(key);
      }
    }
    for (const hostId of this.hosts.keys()) {
      if (!this.hostInterest.has(hostId)) this.hosts.delete(hostId);
    }
  }

  /**
   * Samples a host's active machines, or only `only`, in one libvirt call:
   * the stats sampler batches reads that arrive together. Machines sampled
   * moments ago are skipped.
   */
  private sampleMachines(hostId: string, only?: readonly string[]) {
    return this.once(`machines:${hostId}`, async () => {
      const now = Date.now();
      const uuids = (only ?? this.model.activeMachines(hostId)).filter(
        (uuid) => {
          const ring = this.machines.get(machineKey(hostId, uuid));
          return !ring || now - ring.sampledAt >= FRESH_MS;
        },
      );
      if (uuids.length === 0) return;
      const signal = AbortSignal.timeout(SAMPLE_TIMEOUT_MS);
      await Promise.all(
        uuids.map(async (uuid) => {
          const ref = { hostId, uuid };
          try {
            const stats = await this.inventory.getMachineStats(ref, signal);
            this.recordMachine(hostId, uuid, this.model.withVcpus(ref, stats));
          } catch {
            // A machine that cannot be read now is tried again next step.
          }
        }),
      );
    });
  }

  private sampleHost(hostId: string) {
    return this.once(`host:${hostId}`, async () => {
      const ring = this.hosts.get(hostId);
      if (ring && Date.now() - ring.sampledAt < FRESH_MS) return;
      try {
        const resources = await this.inventory.readHostResources(
          hostId,
          AbortSignal.timeout(SAMPLE_TIMEOUT_MS),
        );
        this.ringOf(this.hosts, hostId).push(hostSample(resources));
      } catch (error) {
        this.logger.debug(`Could not sample host ${hostId}: ${String(error)}`);
      }
    });
  }

  private once(key: string, run: () => Promise<void>) {
    const running = this.inFlight.get(key);
    if (running) return running;
    const promise = run().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  private ringOf(map: Map<string, PulseRing>, key: string) {
    let ring = map.get(key);
    if (!ring) map.set(key, (ring = new PulseRing()));
    return ring;
  }

  private pulseOf(
    ring: PulseRing | undefined,
    history: boolean | undefined,
    now: number,
  ) {
    const latest = ring?.latest(now) ?? null;
    return {
      at: latest?.at ?? null,
      cpu: latest?.cpu ?? null,
      memory: latest?.memory ?? null,
      memoryUsedBytes: ring?.memoryUsedBytes ?? null,
      memoryTotalBytes: ring?.memoryTotalBytes ?? null,
      ...(history && ring ? { history: ring.history(now) } : {}),
    };
  }
}
