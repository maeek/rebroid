import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  LibvirtAdapterError,
  type HostId,
  type HostSummary,
  type MachineRef,
  type InventoryChange,
  LIBVIRT_INVENTORY_EVENTS,
  type LibvirtInventoryEventsPort,
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
  summaryOf,
  type MachineDetail,
  type MachineSummary,
  type MachineStats,
  type NetworkRef,
  type NetworkSummary,
  type StoragePoolSummary,
  type VolumeSummary,
} from '@rebroid/libvirt-adapter/contracts';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import type { MachineAnnotation } from '../metadata/machine-metadata.rules';
import { type Caller, canSeeMachine } from '../scope/caller';
import { KeyedDebounce } from './keyed-debounce';
import { MACHINE_OWNERSHIP, type MachineOwnership } from './machine-ownership';
import type {
  HostReadStatus,
  InventoryReadEvent,
} from './inventory-read-types';

/** How long a changed object waits for more changes before it is read again. */
export const objectDebounceMs = 250;
const objectMaxWaitMs = 2_000;
const rebuildBackoffMs = { first: 1_000, max: 30_000 };

interface CachedVolumes {
  volumes: VolumeSummary[];
  refreshedAt: Date;
}

/** Everything the read model keeps for one host. */
interface HostEntry {
  /** True after the first full build; the snapshot is then kept through outages. */
  built: boolean;
  /** True while the snapshot is known to follow the host's events. */
  live: boolean;
  refreshedAt: Date | null;
  machines: Map<string, MachineSummary>;
  /** Each machine's disks and interfaces from the same reads, for host-level views; never streamed. */
  hardware: Map<string, MachineHardware>;
  networks: NetworkSummary[];
  pools: StoragePoolSummary[];
  volumes: Map<string, CachedVolumes>;
  /** Bumps for every pool event, so a volume read that raced one is not cached. */
  poolEpochs: Map<string, number>;
  /** Bumps whenever the host's connection changes; work of an older generation is dropped. */
  generation: number;
  abort: AbortController;
  /** Objects that changed while a full build was running. */
  changedDuringBuild: Map<string, ObjectChange> | null;
  failedBuilds: number;
  retry: NodeJS.Timeout | null;
  /** Per machine: reads started and the newest read whose result was applied. A result older than the applied one is dropped. */
  reads: Map<string, { started: number; applied: number }>;
}

type ObjectChange = Extract<InventoryChange, { uuid: string }>;

/** What attaches a machine to networks and storage. */
export type MachineHardware = Pick<
  MachineDetail,
  'uuid' | 'name' | 'disks' | 'interfaces'
>;

const hardwareOf = ({
  uuid,
  name,
  disks,
  interfaces,
}: MachineDetail): MachineHardware => ({ uuid, name, disks, interfaces });

const beginRead = (entry: HostEntry, uuid: string): (() => boolean) => {
  const state = entry.reads.get(uuid) ?? { started: 0, applied: 0 };
  entry.reads.set(uuid, state);
  state.started += 1;
  const seq = state.started;
  /** True when the result may be applied: no newer read was applied before it. */
  return () => {
    if (seq < state.applied) return false;
    state.applied = seq;
    return true;
  };
};

const newEntry = (): HostEntry => ({
  built: false,
  live: false,
  refreshedAt: null,
  machines: new Map(),
  hardware: new Map(),
  networks: [],
  pools: [],
  volumes: new Map(),
  poolEpochs: new Map(),
  generation: 0,
  abort: new AbortController(),
  changedDuringBuild: null,
  failedBuilds: 0,
  retry: null,
  reads: new Map(),
});

const isNotFound = (error: unknown) =>
  error instanceof LibvirtAdapterError && error.kind === 'NotFound';

const objectKey = (change: { kind: string; uuid: string }) =>
  `${change.kind}:${change.uuid}`;

/**
 * The in-memory view of every host's inventory (ADR-0004: libvirt stays the
 * source of truth). Per host it keeps machines, networks and pools, built in
 * full when the adapter says `resynced`, patched by events (an object that
 * changed is read again after a short debounce, a removed one is dropped) and
 * kept, marked stale, while the host is down. Volumes are read on demand,
 * cached, and refreshed on pool events.
 *
 * Reads say per host whether an inventory exists and how fresh it is. The
 * caller's scope decides which machines a read shows; host-level reads are for
 * `all` only. Detail and XML are read from libvirt on request.
 *
 * Public surface: `listMachines`, `getMachine`, `getMachineXml`, `readFresh`, `listNetworks`,
 * `listStoragePools`, `listVolumes`, `hostStatuses`, `hostsLoaded`, `subscribe`, and for the
 * metadata service `annotationOf`, `snapshotOf`, `liveHostIds` and
 * `refreshMachineView`.
 */
@Injectable()
export class InventoryReadModel implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InventoryReadModel.name);
  private readonly entries = new Map<HostId, HostEntry>();
  private readonly published = new Map<HostId, string>();
  /** The last status published per host, so the removal of a host can still be announced with its name. */
  private readonly lastStatus = new Map<HostId, HostReadStatus>();
  private readonly listeners = new Set<(event: InventoryReadEvent) => void>();
  private readonly refreshes = new KeyedDebounce(
    objectDebounceMs,
    objectMaxWaitMs,
    (key, error) => this.logger.warn(`Refresh ${key} failed: ${String(error)}`),
  );
  private stops: (() => void)[] = [];

  constructor(
    @Inject(LIBVIRT_HOSTS)
    private readonly hosts: Pick<
      LibvirtHostsPort,
      'list' | 'listShown' | 'isLoaded' | 'subscribe'
    >,
    @Inject(LIBVIRT_INVENTORY)
    private readonly inventory: LibvirtInventoryPort,
    @Inject(LIBVIRT_INVENTORY_EVENTS)
    events: LibvirtInventoryEventsPort,
    @Inject(MACHINE_OWNERSHIP) private readonly ownership: MachineOwnership,
  ) {
    this.stops.push(
      events.subscribe((change) => this.onChange(change)),
      this.hosts.subscribe((hostId, state) => this.onHostState(hostId, state)),
    );
  }

  onModuleInit() {
    // A host that connected before this module started has already sent its `resynced`.
    for (const host of this.hosts.list()) {
      if (host.state.state === 'connected') void this.build(host.id);
    }
  }

  onModuleDestroy() {
    for (const stop of this.stops) stop();
    this.stops = [];
    this.refreshes.dispose();
    for (const entry of this.entries.values()) this.release(entry);
    this.listeners.clear();
  }

  // ---- reads ----

  /** The state and freshness of every host, also of one that the console does not show. */
  hostStatuses(): HostReadStatus[] {
    return this.hosts.list().map((host) => this.statusOf(host));
  }

  /** Whether a host that is not in `hostStatuses` is really gone. */
  hostsLoaded(): boolean {
    return this.hosts.isLoaded();
  }

  /** The caller's machines on every host, with each host's freshness. */
  listMachines(caller: Caller): {
    hosts: HostReadStatus[];
    machines: MachineSummary[];
  } {
    const { hosts, machines } = this.snapshotAll();
    return {
      hosts,
      machines: machines.filter((machine) => this.visible(caller, machine)),
    };
  }

  /** The hosts that the console shows and every machine on them, for a stream that scopes them itself. */
  snapshotAll(): { hosts: HostReadStatus[]; machines: MachineSummary[] } {
    const hosts = this.hosts.listShown().map((host) => this.statusOf(host));
    const machines = hosts.flatMap((host) => [
      ...(this.entries.get(host.hostId)?.machines.values() ?? []),
    ]);
    return { hosts, machines };
  }

  /** Whether the caller may see a machine, from its owner only. */
  isVisible(caller: Caller, ref: MachineRef): boolean {
    return canSeeMachine(caller, this.ownership.ownerOf(ref));
  }

  /** `NotFound` for a machine outside the caller's scope, as for one that does not exist. */
  assertVisible(caller: Caller, ref: MachineRef) {
    if (!this.isVisible(caller, ref)) throw new LibvirtAdapterError('NotFound');
  }

  /** The same answer for the parts of a machine that only the `all` scope has. That scope sees every machine. */
  assertAdmin(caller: Caller) {
    if (caller.scope !== 'all') throw new LibvirtAdapterError('NotFound');
  }

  /** The owner of a machine, for responses. */
  ownerOf(ref: MachineRef): string | null {
    return this.ownership.ownerOf(ref);
  }

  /** Owner, tags, note, display name, icon and colour of a machine, for responses. */
  annotationOf(ref: MachineRef): MachineAnnotation {
    const { tags, note, displayName, icon, color } =
      this.ownership.metadataOf?.(ref) ?? {
        tags: [],
        note: '',
        displayName: null,
        icon: null,
        color: null,
      };
    return {
      ownerUserId: this.ownership.ownerOf(ref),
      tags,
      note,
      displayName,
      icon,
      color,
    };
  }

  /**
   * What a host's snapshot says now: the machine ids it holds and whether it
   * is live (connected and following events). Null before the host's first
   * build, or for an unknown host.
   */
  snapshotOf(
    hostId: HostId,
  ): { live: boolean; machineIds: ReadonlySet<string> } | null {
    const entry = this.entries.get(hostId);
    if (!entry?.built) return null;
    const host = this.hosts.list().find((candidate) => candidate.id === hostId);
    return {
      live: host?.state.state === 'connected' && entry.live,
      machineIds: new Set(entry.machines.keys()),
    };
  }

  /** Hosts whose snapshot is live. */
  liveHostIds(): HostId[] {
    return [...this.entries.keys()].filter(
      (hostId) => this.snapshotOf(hostId)?.live,
    );
  }

  /**
   * Announces a machine again after its owner, tags or note changed, so
   * streams show the new values (and drop it for a user who lost sight of it).
   */
  refreshMachineView(ref: MachineRef) {
    const machine = this.entries.get(ref.hostId)?.machines.get(ref.uuid);
    if (machine) this.emit({ kind: 'machine', machine });
  }

  /**
   * Drops a machine Rebroid just deleted from the host's snapshot, so lists
   * stop showing it before its `undefined` event arrives.
   */
  machineRemoved(ref: MachineRef) {
    const entry = this.entries.get(ref.hostId);
    if (!entry?.live) return;
    this.refreshes.cancel(`${ref.hostId}/machine:${ref.uuid}`);
    this.removeMachine(entry, ref.hostId, ref.uuid);
  }

  /** The host's read status, for a result about it. */
  hostStatus(hostId: HostId): HostReadStatus {
    return this.statusOfHost(hostId);
  }

  /** `NotFound` for a machine outside the caller's scope, as for one that does not exist. */
  async getMachine(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; machine: MachineDetail }> {
    this.assertVisible(caller, ref);
    const machine = await this.inventory.getMachine(ref, signal);
    return { host: this.statusOfHost(ref.hostId), machine };
  }

  /**
   * Reads a machine from its host now, without a scope check (the caller has
   * made it), and puts what it read in the host's snapshot, so a change Rebroid
   * just made shows at once and does not wait for the machine's event.
   */
  async readFresh(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; machine: MachineSummary }> {
    const startEntry = this.entries.get(ref.hostId);
    const claim = startEntry ? beginRead(startEntry, ref.uuid) : null;
    const detail = await this.inventory.getMachine(ref, signal);
    const machine = summaryOf(detail);
    const entry = this.entries.get(ref.hostId);
    if (entry?.live && !entry.changedDuringBuild) {
      if (entry === startEntry && claim && !claim()) {
        // A read that started later was faster, so its answer is the fresh one.
        const newer = entry.machines.get(machine.uuid) ?? machine;
        return { host: this.statusOfHost(ref.hostId), machine: newer };
      }
      entry.machines.set(machine.uuid, machine);
      entry.hardware.set(machine.uuid, hardwareOf(detail));
      entry.refreshedAt = new Date();
      this.emit({ kind: 'machine', machine });
    }
    return { host: this.statusOfHost(ref.hostId), machine };
  }

  async getMachineXml(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; xml: string }> {
    this.assertVisible(caller, ref);
    const xml = await this.inventory.getMachineXml(ref, signal);
    return { host: this.statusOfHost(ref.hostId), xml };
  }

  /** The UUIDs of a host's machines that libvirt reports active, from the snapshot. */
  activeMachines(hostId: HostId): string[] {
    const active: string[] = [];
    for (const machine of this.entries.get(hostId)?.machines.values() ?? []) {
      if (['running', 'blocked', 'paused'].includes(machine.state)) {
        active.push(machine.uuid);
      }
    }
    return active;
  }

  /** One sample of a visible machine's live statistics; null while it is not running. */
  async getMachineStats(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; stats: MachineStats | null }> {
    this.assertVisible(caller, ref);
    const stats = this.withVcpus(
      ref,
      await this.inventory.getMachineStats(ref, signal),
    );
    return { host: this.statusOfHost(ref.hostId), stats };
  }

  /**
   * Some hosts leave `vcpu.current` out of a sample; the machine's own vCPU
   * count from the snapshot stands in, so CPU time can still become a share.
   */
  withVcpus(ref: MachineRef, stats: MachineStats | null): MachineStats | null {
    if (!stats || stats.vcpus !== null) return stats;
    const vcpus = this.entries.get(ref.hostId)?.machines.get(ref.uuid)?.vcpus;
    return vcpus ? { ...stats, vcpus } : stats;
  }

  listNetworks(
    caller: Caller,
    hostId: HostId,
  ): { host: HostReadStatus; networks: NetworkSummary[] } {
    this.assertAll(caller);
    const host = this.statusOfHost(hostId);
    return { host, networks: this.entries.get(hostId)?.networks ?? [] };
  }

  /**
   * The disks and interfaces of every machine on a host, from the snapshot the
   * stream keeps current, so a network or pool page needs no read per machine.
   * Only for the `all` scope.
   */
  listMachineHardware(
    caller: Caller,
    hostId: HostId,
  ): { host: HostReadStatus; machines: MachineHardware[] } {
    this.assertAll(caller);
    const host = this.statusOfHost(hostId);
    const hardware = this.entries.get(hostId)?.hardware;
    return { host, machines: hardware ? [...hardware.values()] : [] };
  }

  /** The network's XML, read from libvirt. Only for the `all` scope. */
  async getNetworkXml(
    caller: Caller,
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; xml: string }> {
    this.assertAll(caller);
    const xml = await this.inventory.getNetworkXml(ref, signal);
    return { host: this.statusOfHost(ref.hostId), xml };
  }

  /**
   * Reads the host's networks again and keeps them as the snapshot, so a
   * change the caller just made shows at once and does not wait for the
   * network's event. `NotFound` when the network is gone.
   */
  async readNetworkFresh(
    caller: Caller,
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; network: NetworkSummary }> {
    const { host, networks } = await this.readNetworksFresh(
      caller,
      ref.hostId,
      signal,
    );
    const uuid = ref.uuid.toLowerCase();
    const network = networks.find((candidate) => candidate.uuid === uuid);
    if (!network) throw new LibvirtAdapterError('NotFound');
    return { host, network };
  }

  /** Like `readNetworkFresh` for all of a host's networks. */
  async readNetworksFresh(
    caller: Caller,
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; networks: NetworkSummary[] }> {
    this.assertAll(caller);
    const startEntry = this.entries.get(hostId);
    const networks = await this.inventory.listNetworks(hostId, signal);
    const entry = this.entries.get(hostId);
    if (entry?.live && entry === startEntry && !entry.changedDuringBuild) {
      entry.networks = networks;
      entry.refreshedAt = new Date();
    }
    return { host: this.statusOfHost(hostId), networks };
  }

  listStoragePools(
    caller: Caller,
    hostId: HostId,
  ): { host: HostReadStatus; pools: StoragePoolSummary[] } {
    this.assertAll(caller);
    const host = this.statusOfHost(hostId);
    return { host, pools: this.entries.get(hostId)?.pools ?? [] };
  }

  /**
   * Reads a host's pools from libvirt now and puts them in the host's
   * snapshot, so a change Rebroid just made shows at once and does not wait
   * for the pool's event. For `all` only.
   */
  async readFreshStoragePools(
    caller: Caller,
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus; pools: StoragePoolSummary[] }> {
    this.assertAll(caller);
    const entry = this.entries.get(hostId);
    const generation = entry?.generation;
    const pools = await this.inventory.listStoragePools(hostId, signal);
    if (entry?.live && entry.generation === generation) {
      entry.pools = pools;
      const present = new Set(pools.map((pool) => pool.uuid));
      for (const uuid of [...entry.volumes.keys()]) {
        if (!present.has(uuid)) entry.volumes.delete(uuid);
      }
      entry.refreshedAt = new Date();
    }
    return { host: this.statusOfHost(hostId), pools };
  }

  /**
   * The volumes of a pool. The first read goes to libvirt (so its errors
   * reach the caller) and is then cached and kept current by pool events;
   * after that a read during an outage returns the cache, marked stale.
   */
  async listVolumes(
    caller: Caller,
    hostId: HostId,
    poolUuid: string,
    signal?: AbortSignal,
  ): Promise<{
    host: HostReadStatus;
    volumes: VolumeSummary[];
    refreshedAt: Date | null;
  }> {
    this.assertAll(caller);
    const status = this.statusOfHost(hostId);
    const entry = this.entries.get(hostId);
    const cached = entry?.volumes.get(poolUuid);
    if (cached) {
      return {
        host: status,
        volumes: cached.volumes,
        refreshedAt: cached.refreshedAt,
      };
    }
    const generation = entry?.generation;
    const epoch = entry?.poolEpochs.get(poolUuid) ?? 0;
    const volumes = await this.inventory.listVolumes(hostId, poolUuid, signal);
    const refreshedAt = new Date();
    if (
      entry &&
      entry.live &&
      entry.generation === generation &&
      (entry.poolEpochs.get(poolUuid) ?? 0) === epoch
    ) {
      entry.volumes.set(poolUuid, { volumes, refreshedAt });
    }
    return { host: this.statusOfHost(hostId), volumes, refreshedAt };
  }

  /**
   * Reads a pool's volumes from libvirt now and puts them in the host's
   * snapshot, so a change Rebroid just made shows at once. When the read
   * fails, the list from before the change is dropped and the next reader
   * asks libvirt. For `all` only.
   */
  async readFreshVolumes(
    caller: Caller,
    hostId: HostId,
    poolUuid: string,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus }> {
    this.assertAll(caller);
    const entry = this.entries.get(hostId);
    const generation = entry?.generation;
    const isCurrent = () => entry?.live && entry.generation === generation;
    try {
      const volumes = await this.inventory.listVolumes(
        hostId,
        poolUuid,
        signal,
      );
      if (isCurrent()) {
        entry?.volumes.set(poolUuid, { volumes, refreshedAt: new Date() });
      }
    } catch (error) {
      // The list of a host that went down stays: reconnecting reads it again.
      if (isCurrent()) entry?.volumes.delete(poolUuid);
      throw error;
    }
    return { host: this.statusOfHost(hostId) };
  }

  /** Changes of hosts and machines, unscoped. Returns a function that stops the listener. */
  subscribe(listener: (event: InventoryReadEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ---- host states and events ----

  private onHostState(hostId: HostId, state: { state: string }) {
    if (state.state === 'disabled') {
      this.drop(hostId);
    } else if (state.state !== 'connected') {
      this.markDown(hostId);
    }
    this.publishHost(hostId);
  }

  private onChange(change: InventoryChange) {
    if ('uuid' in change) {
      this.onObjectChange(change);
    } else if (change.kind === 'resynced') {
      void this.build(change.hostId);
    } else {
      this.markDown(change.hostId);
      if (!this.hosts.list().some((host) => host.id === change.hostId)) {
        this.drop(change.hostId);
      }
      this.publishHost(change.hostId);
    }
  }

  private onObjectChange(change: ObjectChange) {
    const entry = this.entries.get(change.hostId);
    if (!entry) return;
    if (entry.changedDuringBuild) {
      entry.changedDuringBuild.set(objectKey(change), change);
      return;
    }
    if (!entry.live) return;
    this.applyChange(entry, change);
  }

  private applyChange(entry: HostEntry, change: ObjectChange) {
    const { hostId, uuid } = change;
    if (change.kind === 'machine') {
      if (change.change === 'undefined') {
        this.refreshes.cancel(`${hostId}/machine:${uuid}`);
        this.removeMachine(entry, hostId, uuid);
        return;
      }
      this.refreshes.schedule(`${hostId}/machine:${uuid}`, () =>
        this.refreshMachine(hostId, uuid, entry),
      );
      return;
    }
    const kind = change.kind;
    if (kind === 'storage-pool') {
      entry.poolEpochs.set(uuid, (entry.poolEpochs.get(uuid) ?? 0) + 1);
      if (entry.volumes.has(uuid)) {
        if (change.change === 'undefined') {
          entry.volumes.delete(uuid);
        } else {
          this.refreshes.schedule(`${hostId}/volumes:${uuid}`, () =>
            this.refreshVolumes(hostId, uuid, entry),
          );
        }
      }
    }
    // One list read serves every network (or pool) that changed in the window.
    this.refreshes.schedule(`${hostId}/${kind}s`, () =>
      this.refreshCollection(hostId, kind, entry),
    );
  }

  // ---- building and patching ----

  private async build(hostId: HostId): Promise<void> {
    const entry = this.entryFor(hostId);
    this.release(entry);
    const generation = entry.generation;
    const signal = entry.abort.signal;
    entry.changedDuringBuild = new Map();
    try {
      const { machines, networks, pools } =
        await this.inventory.readHostSnapshot(hostId, signal);
      if (entry.generation !== generation) return;
      entry.machines = new Map(
        machines.map((machine) => [machine.uuid, summaryOf(machine)]),
      );
      entry.hardware = new Map(
        machines.map((machine) => [machine.uuid, hardwareOf(machine)]),
      );
      entry.networks = networks;
      entry.pools = pools;
      const poolUuids = new Set(pools.map((pool) => pool.uuid));
      for (const uuid of [...entry.volumes.keys()]) {
        if (!poolUuids.has(uuid)) entry.volumes.delete(uuid);
      }
      entry.built = true;
      entry.live = true;
      entry.failedBuilds = 0;
      entry.refreshedAt = new Date();
      const changed = [...(entry.changedDuringBuild?.values() ?? [])];
      entry.changedDuringBuild = null;
      this.publishHost(hostId, true, [...entry.machines.values()]);
      for (const change of changed) this.applyChange(entry, change);
      for (const uuid of entry.volumes.keys()) {
        this.refreshes.schedule(`${hostId}/volumes:${uuid}`, () =>
          this.refreshVolumes(hostId, uuid, entry),
        );
      }
    } catch (error) {
      if (entry.generation !== generation) return;
      entry.changedDuringBuild = null;
      entry.live = false;
      this.logger.warn(
        `Building the inventory of host ${hostId} failed: ${String(error)}`,
      );
      this.scheduleRebuild(hostId, entry);
      this.publishHost(hostId);
    }
  }

  private scheduleRebuild(hostId: HostId, entry: HostEntry) {
    const generation = entry.generation;
    const delay = Math.min(
      rebuildBackoffMs.max,
      rebuildBackoffMs.first * 2 ** entry.failedBuilds,
    );
    entry.failedBuilds += 1;
    entry.retry = setTimeout(() => {
      entry.retry = null;
      if (
        entry.generation === generation &&
        this.entries.get(hostId) === entry
      ) {
        void this.build(hostId);
      }
    }, delay);
    entry.retry.unref?.();
  }

  private async refreshMachine(
    hostId: HostId,
    uuid: string,
    entry: HostEntry,
  ): Promise<void> {
    const generation = entry.generation;
    const claim = beginRead(entry, uuid);
    try {
      const detail = await this.inventory.getMachine(
        { hostId, uuid },
        entry.abort.signal,
      );
      if (entry.generation !== generation) return;
      if (!claim()) return;
      const machine = summaryOf(detail);
      entry.machines.set(uuid, machine);
      entry.hardware.set(uuid, hardwareOf(detail));
      entry.refreshedAt = new Date();
      this.emit({ kind: 'machine', machine });
    } catch (error) {
      if (entry.generation !== generation) return;
      if (isNotFound(error)) {
        entry.refreshedAt = new Date();
        this.removeMachine(entry, hostId, uuid);
        return;
      }
      this.rebuildAfterFailure(hostId, entry, error);
    }
  }

  private async refreshCollection(
    hostId: HostId,
    kind: 'network' | 'storage-pool',
    entry: HostEntry,
  ): Promise<void> {
    const generation = entry.generation;
    try {
      if (kind === 'network') {
        const networks = await this.inventory.listNetworks(
          hostId,
          entry.abort.signal,
        );
        if (entry.generation !== generation) return;
        entry.networks = networks;
      } else {
        const pools = await this.inventory.listStoragePools(
          hostId,
          entry.abort.signal,
        );
        if (entry.generation !== generation) return;
        entry.pools = pools;
        const present = new Set(pools.map((pool) => pool.uuid));
        for (const uuid of [...entry.volumes.keys()]) {
          if (!present.has(uuid)) entry.volumes.delete(uuid);
        }
      }
      entry.refreshedAt = new Date();
    } catch (error) {
      if (entry.generation !== generation) return;
      this.rebuildAfterFailure(hostId, entry, error);
    }
  }

  private async refreshVolumes(
    hostId: HostId,
    poolUuid: string,
    entry: HostEntry,
  ): Promise<void> {
    const generation = entry.generation;
    try {
      const volumes = await this.inventory.listVolumes(
        hostId,
        poolUuid,
        entry.abort.signal,
      );
      if (entry.generation !== generation) return;
      entry.volumes.set(poolUuid, { volumes, refreshedAt: new Date() });
    } catch (error) {
      if (entry.generation !== generation) return;
      // A pool that went away or stopped has no volumes to show.
      if (
        error instanceof LibvirtAdapterError &&
        (error.kind === 'NotFound' || error.kind === 'InvalidState')
      ) {
        entry.volumes.delete(poolUuid);
        return;
      }
      this.rebuildAfterFailure(hostId, entry, error);
    }
  }

  /** A read that failed for a reason other than "gone" leaves the snapshot in doubt: read everything again. */
  private rebuildAfterFailure(
    hostId: HostId,
    entry: HostEntry,
    error: unknown,
  ) {
    if (entry.retry) return;
    this.logger.warn(
      `A refresh on host ${hostId} failed, rebuilding its inventory: ${String(error)}`,
    );
    entry.live = false;
    this.scheduleRebuild(hostId, entry);
    this.publishHost(hostId);
  }

  private removeMachine(entry: HostEntry, hostId: HostId, uuid: string) {
    // Each read compares against the record it started with, so a settled record can go: a read still in
    // flight is older than the applied one and stays dropped. A record with a newer read pending stays.
    const reads = entry.reads.get(uuid);
    if (reads && reads.started === reads.applied) entry.reads.delete(uuid);
    entry.hardware.delete(uuid);
    if (!entry.machines.delete(uuid)) return;
    this.emit({ kind: 'machine-removed', hostId, uuid });
  }

  // ---- entries ----

  private entryFor(hostId: HostId): HostEntry {
    let entry = this.entries.get(hostId);
    if (!entry) {
      entry = newEntry();
      this.entries.set(hostId, entry);
    }
    return entry;
  }

  /** Cancels what is in flight for the host and starts a new generation. */
  private release(entry: HostEntry) {
    entry.generation += 1;
    entry.abort.abort();
    entry.abort = new AbortController();
    if (entry.retry) clearTimeout(entry.retry);
    entry.retry = null;
    entry.changedDuringBuild = null;
  }

  private markDown(hostId: HostId) {
    const entry = this.entries.get(hostId);
    if (!entry) return;
    this.release(entry);
    this.refreshes.cancel(`${hostId}/`);
    entry.live = false;
  }

  private drop(hostId: HostId) {
    const entry = this.entries.get(hostId);
    if (!entry) return;
    this.release(entry);
    this.refreshes.cancel(`${hostId}/`);
    this.entries.delete(hostId);
    // Streams drop what they showed of the host; its `host` event follows from the caller.
    for (const uuid of entry.machines.keys()) {
      this.emit({ kind: 'machine-removed', hostId, uuid, hostDropped: true });
    }
  }

  // ---- status and publishing ----

  private statusOfHost(hostId: HostId): HostReadStatus {
    const host = this.hosts.list().find((candidate) => candidate.id === hostId);
    if (!host) throw new LibvirtAdapterError('NotFound');
    return this.statusOf(host);
  }

  private statusOf(host: HostSummary): HostReadStatus {
    const entry = this.entries.get(host.id);
    const available = entry?.built ?? false;
    const connected = host.state.state === 'connected';
    return {
      hostId: host.id,
      name: host.name,
      kind: host.kind,
      state: host.state.state,
      available,
      stale: available && !(connected && entry?.live),
      refreshedAt: entry?.refreshedAt ?? null,
    };
  }

  private publishHost(
    hostId: HostId,
    force = false,
    machines?: MachineSummary[],
  ) {
    const host = this.hosts.list().find((candidate) => candidate.id === hostId);
    if (!host) {
      this.published.delete(hostId);
      const last = this.lastStatus.get(hostId);
      this.lastStatus.delete(hostId);
      // A removed host: say it has no inventory any more.
      if (last) {
        this.emit({
          kind: 'host',
          host: {
            ...last,
            state: 'disabled',
            available: false,
            stale: false,
            refreshedAt: null,
          },
        });
      }
      return;
    }
    const status = this.statusOf(host);
    this.lastStatus.set(hostId, status);
    const key = `${status.state}|${status.available}|${status.stale}`;
    const changed = this.published.get(hostId) !== key;
    this.published.set(hostId, key);
    if (machines) {
      this.emit({ kind: 'host-machines', host: status, machines });
    } else if (changed || force) {
      this.emit({ kind: 'host', host: status });
    }
  }

  private emit(event: InventoryReadEvent) {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        this.logger.warn(`An inventory listener failed: ${String(error)}`);
      }
    }
  }

  // ---- scope ----

  private visible(caller: Caller, machine: MachineSummary) {
    return this.isVisible(caller, {
      hostId: machine.hostId,
      uuid: machine.uuid,
    });
  }

  /** Host-level objects are for `all`: the BFF never sends an owner scope here. */
  /** Host-level objects are for the `all` scope: refuses any other caller. */
  assertAll(caller: Caller) {
    if (caller.scope !== 'all') {
      throw new ForbiddenException({
        code: 'scope_forbidden',
        message: 'Only administrators can read host-level objects.',
      });
    }
  }
}
