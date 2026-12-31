import {
  ConnectGetAllDomainStatsFlags,
  ConnectListAllDomainsFlags,
  DomainStatsTypes,
  DomainXMLFlags,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullNetwork,
  type NonnullStoragePool,
  type NonnullStorageVol,
  StorageXMLFlags,
} from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import { adapterLogger } from '../log';
import type { HostCalls } from '../connection/host-call';
import {
  isDriverMissing,
  libvirtErrorKind,
  rawErrorDetail,
} from '../connection/error-mapping';
import type { HostLane } from '../connection/host-lanes';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import type {
  HostSnapshot,
  LibvirtInventoryPort,
} from '../contracts/libvirt-inventory.port';
import type { HostResources } from '../contracts/libvirt-host-resources';
import type { InventoryWarning } from '../contracts/libvirt-inventory-warning';
import {
  type MachineDetail,
  type MachineState,
} from '../contracts/libvirt-machine';
import { pendingChangesOf } from '../insights/definition-drift';
import type {
  MachineStats,
  MachineStatsOfHost,
} from '../contracts/libvirt-machine-stats';
import type { NetworkRef, NetworkSummary } from '../contracts/libvirt-network';
import type {
  StoragePoolState,
  StoragePoolSummary,
  VolumeSummary,
} from '../contracts/libvirt-storage';
import type { StoragePoolRef } from '../contracts/libvirt-storage-pool-lifecycle.port';
import { isJobTaken, readDomainXml } from './domain-xml';
import { domainHandle, networkHandle, storagePoolHandle } from './handles';
import { READ_CONCURRENCY, speculative } from './read-calls';
import { SharedRead } from './shared-read';
import { readMachineStats } from './machine-stats';
import { readMachineXml, type MachineXmlFacts } from './machine-xml';
import { machineStateOf } from './machine-state';
import { readNetworkXml } from './network-xml';
import { readPoolXml, readVolumeXml } from './storage-xml';
import { formatUuid, uuidBytes } from './uuid';

/**
 * How long a sample of a host's resources or a machine's statistics answers
 * further reads. Shorter than the console's 5 s poll, so every poll of one
 * viewer gets a new sample.
 */
const SAMPLE_TTL_MS = 2_000;

const MACHINE_STATS =
  DomainStatsTypes.CPU_TOTAL |
  DomainStatsTypes.BALLOON |
  DomainStatsTypes.VCPU |
  DomainStatsTypes.INTERFACE |
  DomainStatsTypes.BLOCK;

/**
 * XML is never read with libvirt's `SECURE` flag (1), which would include
 * secrets such as console passwords.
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

/** libvirt's `VIR_NODE_CPU_STATS_ALL_CPUS` and `VIR_NODE_MEMORY_STATS_ALL_CELLS`. */
const ALL_CPUS = -1;
const ALL_CELLS = -1;

/** One named node statistic as a number, or 0 when the driver does not report it. */
const fieldOf =
  (params: readonly { field: string; value: bigint }[]) =>
  (name: string): number =>
    Number(params.find((param) => param.field === name)?.value ?? 0n);

/** The states without a process, in which a machine has nothing but its stored definition. */
const offStates: ReadonlySet<MachineState> = new Set(['shutoff', 'crashed']);

/** What a machine read takes from the list or the lookup instead of the handle. */
interface MachineFacts {
  name: string;
  persistent: boolean;
  autostart: boolean;
}

/** A full snapshot reads on the event connection, away from other work. */
type ReadLane = Extract<HostLane, 'events' | 'read'>;

const logger = adapterLogger('LibvirtInventory');

/** A host without the driver of a list has nothing to list. */
const noneWithoutDriver =
  <T>(none: T) =>
  (error: unknown): T => {
    if (isDriverMissing(error)) return none;
    throw error;
  };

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
 * `LibvirtInventoryPort` on the host's lanes. Every read is one call on a lane
 * (so a host that is down fails with `HostUnavailable` and a deadline covers
 * the whole read); the libvirt objects are translated into the
 * contract types here, so nothing outside the adapter handles XML.
 *
 * A read costs one round trip to the host where libvirt allows it: objects are
 * addressed by UUID without a lookup first (see `handles.ts`), and the calls
 * of one read go out together. Machine statistics and host resources are
 * samples many readers share (`SharedRead`).
 */
export class LibvirtInventoryService implements LibvirtInventoryPort {
  private readonly stats: SharedRead<string, MachineStats | null>;
  /** Which of two places on the lane a sample of every machine takes. */
  private statsPlace: 0 | 1 = 0;
  private readonly resources: SharedRead<HostId, HostResources>;
  private readonly nodeStatCounts = new Map<HostId, NodeStatCounts>();

  constructor(private readonly host: HostCalls) {
    this.stats = new SharedRead(SAMPLE_TTL_MS, (uuid) =>
      this.sampleMachineStats(uuid),
    );
    this.resources = new SharedRead(SAMPLE_TTL_MS, (hostId) =>
      this.sampleHostResources(hostId),
    );
  }

  async readHostSnapshot(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<HostSnapshot> {
    const [machines, networks, pools] = await Promise.all([
      this.listMachinesOn(hostId, signal, 'events'),
      this.listNetworksOn(hostId, signal, 'events'),
      this.listStoragePools(hostId, signal),
    ]);
    return { machines, networks, pools };
  }

  private async listMachinesOn(
    hostId: HostId,
    signal: AbortSignal | undefined,
    lane: ReadLane,
  ): Promise<MachineDetail[]> {
    const { domains, persistent, autostart } = await this.host.call(
      {
        procedure: 'connectListAllDomains',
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
    const machines = await pLimit(READ_CONCURRENCY).map(
      domains,
      async (dom) => {
        const uuid = formatUuid(dom.uuid);
        try {
          return await this.host.call(
            {
              procedure: 'domainGetXmlDesc',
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
    return await this.host.call(
      { procedure: 'nodeGetCpuStats', lane: 'read' },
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
          collectedAtMs: Date.now(),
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
    return await this.host.call(
      { procedure: 'domainLookupByUuid', lane: 'read', signal },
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
    return await this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
      (client, callSignal) =>
        readDomainXml(client, { dom, flags: NO_XML_FLAGS }, callSignal),
    );
  }

  async getMachineStats(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStats | null> {
    return await this.stats.get(formatUuid(uuidBytes(ref.uuid)), signal);
  }

  /**
   * libvirt reads the machines of a call in turn, so one that hangs keeps the
   * answer about all of them, for as long as it hangs. That call holds the job
   * of the machine, and `NOWAIT` makes the next one pass over it. So after a
   * timeout the next sample takes the other place on the lane instead of
   * waiting for the lost one. There are two, so that these never fill the lane.
   */
  async listMachineStats(
    _hostId: HostId,
    signal?: AbortSignal,
  ): Promise<MachineStatsOfHost[]> {
    try {
      return await this.host.call(
        {
          procedure: 'connectGetAllDomainStats',
          lane: 'slow',
          subject: `every machine, ${this.statsPlace}`,
          signal,
        },
        async (client, callSignal) => {
          const { retStats } = await client.connectGetAllDomainStats(
            {
              doms: [],
              stats: MACHINE_STATS,
              flags:
                ConnectGetAllDomainStatsFlags.ACTIVE |
                ConnectGetAllDomainStatsFlags.NOWAIT,
            },
            { signal: callSignal },
          );
          const sampledAtMs = Date.now();
          return retStats.flatMap(({ dom, params }) => {
            const stats = readMachineStats(params, sampledAtMs);
            return stats ? [{ uuid: formatUuid(dom.uuid), stats }] : [];
          });
        },
      );
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'Timeout')
        this.statsPlace = this.statsPlace === 0 ? 1 : 0;
      throw error;
    }
  }

  /**
   * One machine per call, so that one that hangs does not keep a person who
   * looks at another waiting.
   */
  private sampleMachineStats(uuid: string): Promise<MachineStats | null> {
    return this.host.call(
      { procedure: 'connectGetAllDomainStats', lane: 'slow', subject: uuid },
      async (client, signal) => {
        const { retStats } = await client.connectGetAllDomainStats(
          {
            doms: [domainHandle(uuidBytes(uuid))],
            stats: MACHINE_STATS,
            flags: ConnectGetAllDomainStatsFlags.NOWAIT,
          },
          { signal },
        );
        // libvirt leaves out a machine it does not know.
        if (retStats.length === 0) throw new LibvirtAdapterError('NotFound');
        return readMachineStats(retStats[0].params, Date.now());
      },
    );
  }

  async getNetworkXml(ref: NetworkRef, signal?: AbortSignal): Promise<string> {
    const net = networkHandle(uuidBytes(ref.uuid));
    return await this.host.call(
      { procedure: 'networkGetXmlDesc', lane: 'read', signal },
      async (client, callSignal) => {
        const { xml } = await client.networkGetXmlDesc(
          { net, flags: NO_XML_FLAGS },
          { signal: callSignal },
        );
        return xml;
      },
    );
  }

  async getStoragePoolXml(
    ref: StoragePoolRef,
    signal?: AbortSignal,
  ): Promise<string> {
    const pool = storagePoolHandle(uuidBytes(ref.uuid));
    return await this.host.call(
      { procedure: 'storagePoolGetXmlDesc', lane: 'read', signal },
      async (client, callSignal) => {
        const { xml } = await client.storagePoolGetXmlDesc(
          { pool, flags: StorageXMLFlags.INACTIVE },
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
    return this.listNetworksOn(hostId, signal, 'read');
  }

  private async listNetworksOn(
    hostId: HostId,
    signal: AbortSignal | undefined,
    lane: ReadLane,
  ): Promise<NetworkSummary[]> {
    const networks = await this.host.call(
      {
        procedure: 'connectListAllNetworks',
        signal,
        lane,
      },
      async (client, callSignal) => {
        const { nets } = await client
          .connectListAllNetworks(
            { needResults: 1, flags: 0 },
            { signal: callSignal },
          )
          .catch(noneWithoutDriver({ nets: [] }));
        return pLimit(READ_CONCURRENCY).map(nets, (net) =>
          this.readNetwork(client, callSignal, hostId, net),
        );
      },
    );
    return networks.flatMap((network) => (network ? [network] : []));
  }

  async listStoragePools(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<StoragePoolSummary[]> {
    return await this.host.call(
      {
        procedure: 'connectListAllStoragePools',
        lane: 'pools',
        subject: 'pools',
        signal,
      },
      async (client, callSignal) => {
        const { pools: listed } = await client
          .connectListAllStoragePools(
            { needResults: 1, flags: 0 },
            { signal: callSignal },
          )
          .catch(noneWithoutDriver({ pools: [] }));
        const pools: StoragePoolSummary[] = [];
        for (const listedPool of listed) {
          const pool = await this.readPool(
            client,
            callSignal,
            hostId,
            listedPool,
          );
          if (pool) pools.push(pool);
        }
        return pools;
      },
    );
  }

  async listVolumes(
    hostId: HostId,
    poolUuid: string,
    signal?: AbortSignal,
  ): Promise<VolumeSummary[]> {
    const uuid = uuidBytes(poolUuid);
    const normalizedPoolUuid = formatUuid(uuid);
    return await this.host.call(
      {
        procedure: 'storagePoolListAllVolumes',
        lane: 'slow',
        subject: normalizedPoolUuid,
        signal,
      },
      async (client, callSignal) => {
        const { vols } = await client.storagePoolListAllVolumes(
          { pool: storagePoolHandle(uuid), needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        const volumes: VolumeSummary[] = [];
        for (const vol of vols) {
          const volume = await this.readVolume(
            client,
            callSignal,
            hostId,
            normalizedPoolUuid,
            vol,
          );
          if (volume) volumes.push(volume);
        }
        return volumes;
      },
    );
  }

  private async readMachine(
    client: LibvirtClient,
    signal: AbortSignal,
    hostId: HostId,
    dom: NonnullDomain,
    pendingFacts: MachineFacts | Promise<MachineFacts>,
  ): Promise<MachineDetail> {
    const uuid = formatUuid(dom.uuid);
    // Sent with the others, before it is known whether the machine runs.
    const stored = speculative(
      readDomainXml(client, { dom, flags: DomainXMLFlags.INACTIVE }, signal),
    );
    const [state, xml, flags] = await Promise.all([
      client.domainGetState({ dom, flags: 0 }, { signal }),
      readDomainXml(client, { dom, flags: NO_XML_FLAGS }, signal).catch(
        (error: unknown) => {
          if (isJobTaken(error)) return null;
          throw error;
        },
      ),
      pendingFacts,
    ]);
    const facts: MachineXmlFacts | null =
      xml === null
        ? null
        : readOrNull(`machine ${uuid}`, hostId, () => readMachineXml(xml));
    const machineState = machineStateOf(state.state, state.reason);
    const comparable =
      facts && flags.persistent && !offStates.has(machineState.state);
    const restartNeeded =
      comparable && (await this.differsFromStored(uuid, hostId, xml!, stored));
    return {
      hostId,
      uuid,
      name: flags.name,
      ...machineState,
      vcpus: facts?.vcpus ?? null,
      memoryBytes: facts?.memoryBytes ?? null,
      firmware: facts?.firmware ?? null,
      osId: facts?.osId ?? null,
      autostart: flags.autostart,
      persistent: flags.persistent,
      disks: facts?.disks ?? [],
      interfaces: facts?.interfaces ?? [],
      graphics: facts?.graphics ?? [],
      ...(restartNeeded ? { restartNeeded } : {}),
      ...(facts ? {} : { warning: XML_UNREADABLE }),
    };
  }

  /** Whether a running machine starts with other settings next time. The list shows without the answer. */
  private async differsFromStored(
    uuid: string,
    hostId: HostId,
    running: string,
    stored: Promise<string>,
  ): Promise<boolean> {
    try {
      return pendingChangesOf(running, await stored).length > 0;
    } catch (error) {
      if (isNotFound(error)) throw error;
      logger.debug(
        `The stored XML of machine ${uuid} on host ${hostId} could not be compared: ${rawErrorDetail(error)}`,
      );
      return false;
    }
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
      const info = await client.storagePoolGetInfo({ pool }, { signal });
      const autostart = await client.storagePoolGetAutostart(
        { pool },
        { signal },
      );
      const { xml } = await client.storagePoolGetXmlDesc(
        { pool, flags: 0 },
        { signal },
      );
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
