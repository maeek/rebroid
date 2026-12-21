import { Injectable, Logger } from '@nestjs/common';
import {
  ConnectListAllDomainsFlags,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullNetwork,
  type NonnullStoragePool,
  type NonnullStorageVol,
} from '@rebroid/libvirt-rpc';
import { mapWithConcurrency } from '../../common/map-with-concurrency';
import { libvirtErrorKind, rawErrorDetail } from '../connection/error-mapping';
import type { HostCallKind } from '../connection/host-call';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import type {
  HostSnapshot,
  LibvirtInventoryPort,
} from '../contracts/libvirt-inventory.port';
import type { HostResources } from '../contracts/libvirt-host-resources';
import type { InventoryWarning } from '../contracts/libvirt-inventory-warning';
import {
  summaryOf,
  type MachineDetail,
  type MachineSummary,
} from '../contracts/libvirt-machine';
import type { MachineStats } from '../contracts/libvirt-machine-stats';
import type { NetworkRef, NetworkSummary } from '../contracts/libvirt-network';
import type {
  StoragePoolState,
  StoragePoolSummary,
  VolumeSummary,
} from '../contracts/libvirt-storage';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { domainHandle, networkHandle, storagePoolHandle } from './handles';
import { MachineStatsSampler } from './machine-stats-sampler';
import { SharedRead } from './shared-read';
import { readMachineXml, type MachineXmlFacts } from './machine-xml';
import { machineStateOf } from './machine-state';
import { readNetworkXml } from './network-xml';
import { readPoolXml, readVolumeXml } from './storage-xml';
import { formatUuid, uuidBytes } from './uuid';

/**
 * Objects of one list read at once. Their calls go out together, so a list
 * costs a few round trips instead of one per object; the pool spreads them
 * over its connections.
 */
const READ_CONCURRENCY = 32;

/**
 * How long a host's resources answer further reads. Shorter than the console's
 * 5 s poll, so every poll of one viewer gets a new sample.
 */
const HOST_RESOURCES_TTL_MS = 2_000;

/**
 * Flag 0 is the only value this adapter passes for XML: libvirt's `SECURE`
 * flag (1) would include secrets such as console passwords.
 */
const NO_XML_FLAGS = 0;

const XML_UNREADABLE: InventoryWarning = {
  code: 'xml-unreadable',
  message: 'The XML could not be read, so some fields are missing.',
};

const POOL_STATES: readonly StoragePoolState[] = [
  'inactive',
  'building',
  'running',
  'degraded',
  'inaccessible',
];

const READ: { kind: HostCallKind } = { kind: 'read' };

/** libvirt's `VIR_NODE_CPU_STATS_ALL_CPUS` and `VIR_NODE_MEMORY_STATS_ALL_CELLS`. */
const ALL_CPUS = -1;
const ALL_CELLS = -1;

/** One named node statistic as a number, or 0 when the driver does not report it. */
const fieldOf =
  (params: readonly { field: string; value: bigint }[]) =>
  (name: string): number =>
    Number(params.find((param) => param.field === name)?.value ?? 0n);

/** What a machine read takes from the list or the lookup instead of the handle. */
interface MachineFacts {
  name: string;
  persistent: boolean;
  autostart: boolean;
}

/** The connection a read runs on: a full snapshot uses the one kept for quick reads. */
type ReadLane = 'event' | 'pool';

const logger = new Logger('LibvirtInventory');

/** The facts of the XML, or null (and a log line) when it cannot be read. */
const readOrNull = <T>(
  what: string,
  hostId: HostId,
  read: () => T,
): T | null => {
  try {
    return read();
  } catch (error) {
    logger.warn(
      `The XML of ${what} on host ${hostId} could not be read: ${rawErrorDetail(error)}`,
    );
    return null;
  }
};

/** True for a raw libvirt error or an adapter error that says the object is gone. */
const isNotFound = (error: unknown) => libvirtErrorKind(error) === 'NotFound';

/** How many fields a host's node statistics have; libvirt wants the exact number. */
interface NodeStatCounts {
  cpu: number;
  memory: number;
}

/**
 * `LibvirtInventoryPort` on the host registry's call pool. Every read is one
 * pooled call (so a host that is down fails with `HostUnavailable` and a
 * deadline covers the whole read); the libvirt objects are translated into the
 * contract types here, so nothing outside `libvirt/` handles XML.
 *
 * A read costs one round trip to the host where libvirt allows it: objects are
 * addressed by UUID without a lookup first (see `handles.ts`), and the calls
 * of one read go out together. Machine statistics and host resources are
 * samples many readers share (`MachineStatsSampler`, `SharedRead`).
 */
@Injectable()
export class LibvirtInventoryService implements LibvirtInventoryPort {
  private readonly stats: MachineStatsSampler;
  private readonly resources: SharedRead<HostId, HostResources>;
  private readonly nodeStatCounts = new Map<HostId, NodeStatCounts>();

  constructor(private readonly registry: LibvirtHostRegistry) {
    this.stats = new MachineStatsSampler((hostId, read) =>
      this.registry.call(
        hostId,
        { procedure: 'connectGetAllDomainStats', ...READ },
        read,
      ),
    );
    this.resources = new SharedRead(HOST_RESOURCES_TTL_MS, (hostId) =>
      this.sampleHostResources(hostId),
    );
  }

  async readHostSnapshot(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<HostSnapshot> {
    const [machines, networks, pools] = await Promise.all([
      this.listMachinesOn(hostId, signal, 'event'),
      this.listNetworksOn(hostId, signal, 'event'),
      this.listStoragePoolsOn(hostId, signal, 'event'),
    ]);
    return { machines, networks, pools };
  }

  async listMachines(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<MachineSummary[]> {
    const machines = await this.listMachinesOn(hostId, signal, 'pool');
    return machines.map(summaryOf);
  }

  private async listMachinesOn(
    hostId: HostId,
    signal: AbortSignal | undefined,
    lane: ReadLane,
  ): Promise<MachineDetail[]> {
    const { domains, persistent, autostart } = await this.registry.call(
      hostId,
      {
        procedure: 'connectListAllDomains',
        ...READ,
        signal,
        lane,
      },
      async (client, callSignal) => {
        const list = (flags: number) =>
          client.connectListAllDomains(
            { needResults: 1, flags },
            { signal: callSignal },
          );
        const [all, persistentOnly, autostarted] = await Promise.all([
          list(0),
          list(ConnectListAllDomainsFlags.PERSISTENT),
          list(ConnectListAllDomainsFlags.AUTOSTART),
        ]);
        return {
          domains: all.domains,
          persistent: new Set(
            persistentOnly.domains.map((dom) => formatUuid(dom.uuid)),
          ),
          autostart: new Set(
            autostarted.domains.map((dom) => formatUuid(dom.uuid)),
          ),
        };
      },
    );
    const machines = await mapWithConcurrency(
      domains,
      READ_CONCURRENCY,
      async (dom) => {
        const uuid = formatUuid(dom.uuid);
        try {
          return await this.registry.call(
            hostId,
            {
              procedure: 'domainGetXmlDesc',
              ...READ,
              signal,
              lane,
            },
            (client, callSignal) =>
              this.readMachine(client, callSignal, hostId, dom, {
                name: dom.name,
                persistent: persistent.has(uuid),
                autostart: autostart.has(uuid),
              }),
          );
        } catch (error) {
          // The machine was undefined between the list and this read.
          if (isNotFound(error)) return null;
          throw error;
        }
      },
    );
    return machines.flatMap((machine) => (machine ? [machine] : []));
  }

  readHostResources(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<HostResources> {
    return this.resources.get(hostId, signal);
  }

  private async sampleHostResources(hostId: HostId): Promise<HostResources> {
    const counted = this.nodeStatCounts.get(hostId);
    try {
      return await this.readNodeStats(hostId, counted);
    } catch (error) {
      if (!counted) throw error;
      // The remembered field counts may be those of another daemon: count again.
      this.nodeStatCounts.delete(hostId);
      return this.readNodeStats(hostId, undefined);
    }
  }

  /** libvirt wants the exact number of fields, which a call asking for none returns. */
  private async countNodeStats(
    client: LibvirtClient,
    signal: AbortSignal,
  ): Promise<NodeStatCounts> {
    const [cpu, memory] = await Promise.all([
      client.nodeGetCpuStats(
        { cpuNum: ALL_CPUS, nparams: 0, flags: 0 },
        { signal },
      ),
      client.nodeGetMemoryStats(
        { nparams: 0, cellNum: ALL_CELLS, flags: 0 },
        { signal },
      ),
    ]);
    return { cpu: cpu.nparams, memory: memory.nparams };
  }

  private async readNodeStats(
    hostId: HostId,
    counted: NodeStatCounts | undefined,
  ): Promise<HostResources> {
    return await this.registry.call(
      hostId,
      { procedure: 'nodeGetCpuStats', ...READ },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const counts: NodeStatCounts =
          counted ?? (await this.countNodeStats(client, callSignal));
        const [info, cpu, memory] = await Promise.all([
          client.nodeGetInfo(options),
          client.nodeGetCpuStats(
            { cpuNum: ALL_CPUS, nparams: counts.cpu, flags: 0 },
            options,
          ),
          client.nodeGetMemoryStats(
            { nparams: counts.memory, cellNum: ALL_CELLS, flags: 0 },
            options,
          ),
        ]);
        this.nodeStatCounts.set(hostId, counts);
        const cpuField = fieldOf(cpu.params);
        const memoryField = fieldOf(memory.params);
        return {
          collectedAt: new Date(),
          cpuCount: info.cpus,
          cpu: {
            userNs: cpuField('user'),
            kernelNs: cpuField('kernel'),
            idleNs: cpuField('idle'),
            iowaitNs: cpuField('iowait'),
          },
          memory: {
            totalKib: memoryField('total'),
            freeKib: memoryField('free'),
            buffersKib: memoryField('buffers'),
            cachedKib: memoryField('cached'),
          },
        };
      },
    );
  }

  async getMachine(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineDetail> {
    const uuid = uuidBytes(ref.uuid);
    return await this.registry.call(
      ref.hostId,
      { procedure: 'domainLookupByUuid', ...READ, signal },
      (client, callSignal) => {
        const options = { signal: callSignal };
        const dom = domainHandle(uuid);
        // The lookup gives the name; it goes out with the reads, in one round trip.
        const facts = Promise.all([
          client.domainLookupByUuid({ uuid }, options),
          client.domainIsPersistent({ dom }, options),
          client.domainGetAutostart({ dom }, options),
        ]).then(([found, persistent, autostart]) => ({
          name: found.dom.name,
          persistent: persistent.persistent !== 0,
          autostart: autostart.autostart !== 0,
        }));
        return this.readMachine(client, callSignal, ref.hostId, dom, facts);
      },
    );
  }

  async getMachineXml(ref: MachineRef, signal?: AbortSignal): Promise<string> {
    const dom = domainHandle(uuidBytes(ref.uuid));
    return await this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', ...READ, signal },
      async (client, callSignal) => {
        const { xml } = await client.domainGetXmlDesc(
          { dom, flags: NO_XML_FLAGS },
          { signal: callSignal },
        );
        return xml;
      },
    );
  }

  async getMachineStats(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStats | null> {
    return await this.stats.read(ref.hostId, uuidBytes(ref.uuid), signal);
  }

  async getNetworkXml(ref: NetworkRef, signal?: AbortSignal): Promise<string> {
    const net = networkHandle(uuidBytes(ref.uuid));
    return await this.registry.call(
      ref.hostId,
      { procedure: 'networkGetXmlDesc', ...READ, signal },
      async (client, callSignal) => {
        const { xml } = await client.networkGetXmlDesc(
          { net, flags: NO_XML_FLAGS },
          { signal: callSignal },
        );
        return xml;
      },
    );
  }

  listNetworks(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<NetworkSummary[]> {
    return this.listNetworksOn(hostId, signal, 'pool');
  }

  private async listNetworksOn(
    hostId: HostId,
    signal: AbortSignal | undefined,
    lane: ReadLane,
  ): Promise<NetworkSummary[]> {
    const networks = await this.registry.call(
      hostId,
      {
        procedure: 'connectListAllNetworks',
        ...READ,
        signal,
        lane,
      },
      async (client, callSignal) => {
        const { nets } = await client.connectListAllNetworks(
          { needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        return mapWithConcurrency(nets, READ_CONCURRENCY, (net) =>
          this.readNetwork(client, callSignal, hostId, net),
        );
      },
    );
    return networks.flatMap((network) => (network ? [network] : []));
  }

  listStoragePools(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<StoragePoolSummary[]> {
    return this.listStoragePoolsOn(hostId, signal, 'pool');
  }

  private async listStoragePoolsOn(
    hostId: HostId,
    signal: AbortSignal | undefined,
    lane: ReadLane,
  ): Promise<StoragePoolSummary[]> {
    const pools = await this.registry.call(
      hostId,
      {
        procedure: 'connectListAllStoragePools',
        ...READ,
        signal,
        lane,
      },
      async (client, callSignal) => {
        const { pools: listed } = await client.connectListAllStoragePools(
          { needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        return mapWithConcurrency(listed, READ_CONCURRENCY, (pool) =>
          this.readPool(client, callSignal, hostId, pool),
        );
      },
    );
    return pools.flatMap((pool) => (pool ? [pool] : []));
  }

  async listVolumes(
    hostId: HostId,
    poolUuid: string,
    signal?: AbortSignal,
  ): Promise<VolumeSummary[]> {
    const uuid = uuidBytes(poolUuid);
    const normalizedPoolUuid = formatUuid(uuid);
    const volumes = await this.registry.call(
      hostId,
      { procedure: 'storagePoolListAllVolumes', ...READ, signal },
      async (client, callSignal) => {
        const { vols } = await client.storagePoolListAllVolumes(
          { pool: storagePoolHandle(uuid), needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        return mapWithConcurrency(vols, READ_CONCURRENCY, (vol) =>
          this.readVolume(client, callSignal, hostId, normalizedPoolUuid, vol),
        );
      },
    );
    return volumes.flatMap((volume) => (volume ? [volume] : []));
  }

  private async readMachine(
    client: LibvirtClient,
    signal: AbortSignal,
    hostId: HostId,
    dom: NonnullDomain,
    pendingFacts: MachineFacts | Promise<MachineFacts>,
  ): Promise<MachineDetail> {
    const uuid = formatUuid(dom.uuid);
    const [state, { xml }, flags] = await Promise.all([
      client.domainGetState({ dom, flags: 0 }, { signal }),
      client.domainGetXmlDesc({ dom, flags: NO_XML_FLAGS }, { signal }),
      pendingFacts,
    ]);
    const facts: MachineXmlFacts | null = readOrNull(
      `machine ${uuid}`,
      hostId,
      () => readMachineXml(xml),
    );
    return {
      hostId,
      uuid,
      name: flags.name,
      ...machineStateOf(state.state, state.reason),
      vcpus: facts?.vcpus ?? null,
      memoryBytes: facts?.memoryBytes ?? null,
      firmware: facts?.firmware ?? null,
      osId: facts?.osId ?? null,
      autostart: flags.autostart,
      persistent: flags.persistent,
      disks: facts?.disks ?? [],
      interfaces: facts?.interfaces ?? [],
      graphics: facts?.graphics ?? [],
      ...(facts ? {} : { warning: XML_UNREADABLE }),
    };
  }

  private async readNetwork(
    client: LibvirtClient,
    signal: AbortSignal,
    hostId: HostId,
    net: NonnullNetwork,
  ): Promise<NetworkSummary | null> {
    try {
      const [active, autostart, { xml }] = await Promise.all([
        client.networkIsActive({ net }, { signal }),
        client.networkGetAutostart({ net }, { signal }),
        client.networkGetXmlDesc({ net, flags: 0 }, { signal }),
      ]);
      const uuid = formatUuid(net.uuid);
      const facts = readOrNull(`network ${uuid}`, hostId, () =>
        readNetworkXml(xml),
      );
      return {
        hostId,
        uuid,
        name: net.name,
        state: active.active !== 0 ? 'active' : 'inactive',
        autostart: autostart.autostart !== 0,
        forward: facts?.forward ?? null,
        bridge: facts?.bridge ?? null,
        ipRanges: facts?.ipRanges ?? [],
        ...(facts ? {} : { warning: XML_UNREADABLE }),
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  private async readPool(
    client: LibvirtClient,
    signal: AbortSignal,
    hostId: HostId,
    pool: NonnullStoragePool,
  ): Promise<StoragePoolSummary | null> {
    try {
      const [info, autostart, { xml }] = await Promise.all([
        client.storagePoolGetInfo({ pool }, { signal }),
        client.storagePoolGetAutostart({ pool }, { signal }),
        client.storagePoolGetXmlDesc({ pool, flags: 0 }, { signal }),
      ]);
      const uuid = formatUuid(pool.uuid);
      const facts = readOrNull(`storage pool ${uuid}`, hostId, () =>
        readPoolXml(xml),
      );
      return {
        hostId,
        uuid,
        name: pool.name,
        state: POOL_STATES[info.state] ?? 'inaccessible',
        autostart: autostart.autostart !== 0,
        capacityBytes: Number(info.capacity),
        allocationBytes: Number(info.allocation),
        availableBytes: Number(info.available),
        type: facts?.type ?? null,
        path: facts?.path ?? null,
        ...(facts ? {} : { warning: XML_UNREADABLE }),
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  private async readVolume(
    client: LibvirtClient,
    signal: AbortSignal,
    hostId: HostId,
    poolUuid: string,
    vol: NonnullStorageVol,
  ): Promise<VolumeSummary | null> {
    try {
      // Capacity and allocation come from the XML: not every driver
      // implements storageVolGetInfoFlags (the test driver does not).
      const { xml } = await client.storageVolGetXmlDesc(
        { vol, flags: 0 },
        { signal },
      );
      const facts = readOrNull(`volume ${vol.name}`, hostId, () =>
        readVolumeXml(xml),
      );
      return {
        hostId,
        poolUuid,
        name: vol.name,
        format: facts?.format ?? null,
        capacityBytes: facts?.capacityBytes ?? null,
        allocationBytes: facts?.allocationBytes ?? null,
        ...(facts ? {} : { warning: XML_UNREADABLE }),
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }
}
