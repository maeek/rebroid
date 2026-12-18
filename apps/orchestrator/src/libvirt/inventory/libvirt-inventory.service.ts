import { Injectable, Logger } from '@nestjs/common';
import {
  ConnectGetAllDomainStatsFlags,
  ConnectListAllDomainsFlags,
  DomainStatsTypes,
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
import { readMachineStats } from './machine-stats';
import { readMachineXml, type MachineXmlFacts } from './machine-xml';
import { machineStateOf } from './machine-state';
import { readNetworkXml } from './network-xml';
import { readPoolXml, readVolumeXml } from './storage-xml';
import { formatUuid, uuidBytes } from './uuid';

/** Machines, volumes and the like read at once on one host, so a long list does not queue behind itself. */
const READ_CONCURRENCY = 6;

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

/**
 * `LibvirtInventoryPort` on the host registry's call pool. Every read is one
 * pooled call (so a host that is down fails with `HostUnavailable` and a
 * deadline covers the whole read); the libvirt objects are translated into the
 * contract types here, so nothing outside `libvirt/` handles XML.
 */
@Injectable()
export class LibvirtInventoryService implements LibvirtInventoryPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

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

  listMachines(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<MachineSummary[]> {
    return this.listMachinesOn(hostId, signal, 'pool');
  }

  private async listMachinesOn(
    hostId: HostId,
    signal: AbortSignal | undefined,
    lane: ReadLane,
  ): Promise<MachineSummary[]> {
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
        const all = await list(0);
        const [persistentOnly, autostarted] = await Promise.all([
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
    return machines.flatMap((machine) => (machine ? [summaryOf(machine)] : []));
  }

  async readHostResources(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<HostResources> {
    return await this.registry.call(
      hostId,
      { procedure: 'nodeGetCpuStats', ...READ, signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        // Each statistics call first asks how many fields there are, then reads them.
        const cpuCount = await client.nodeGetCpuStats(
          { cpuNum: ALL_CPUS, nparams: 0, flags: 0 },
          options,
        );
        const memoryCount = await client.nodeGetMemoryStats(
          { nparams: 0, cellNum: ALL_CELLS, flags: 0 },
          options,
        );
        const [info, cpu, memory] = await Promise.all([
          client.nodeGetInfo(options),
          client.nodeGetCpuStats(
            { cpuNum: ALL_CPUS, nparams: cpuCount.nparams, flags: 0 },
            options,
          ),
          client.nodeGetMemoryStats(
            { nparams: memoryCount.nparams, cellNum: ALL_CELLS, flags: 0 },
            options,
          ),
        ]);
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
      async (client, callSignal) => {
        const { dom } = await client.domainLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        // The flag reads join the state and XML reads in one round trip.
        const flags = Promise.all([
          client.domainIsPersistent({ dom }, { signal: callSignal }),
          client.domainGetAutostart({ dom }, { signal: callSignal }),
        ]).then(([persistent, autostart]) => ({
          persistent: persistent.persistent !== 0,
          autostart: autostart.autostart !== 0,
        }));
        return this.readMachine(client, callSignal, ref.hostId, dom, flags);
      },
    );
  }

  async getMachineXml(ref: MachineRef, signal?: AbortSignal): Promise<string> {
    const uuid = uuidBytes(ref.uuid);
    return await this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', ...READ, signal },
      async (client, callSignal) => {
        const { dom } = await client.domainLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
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
    const uuid = uuidBytes(ref.uuid);
    return await this.registry.call(
      ref.hostId,
      { procedure: 'connectGetAllDomainStats', ...READ, signal },
      async (client, callSignal) => {
        const { dom } = await client.domainLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        const { retStats } = await client.connectGetAllDomainStats(
          {
            doms: [dom],
            stats:
              DomainStatsTypes.CPU_TOTAL |
              DomainStatsTypes.BALLOON |
              DomainStatsTypes.VCPU |
              DomainStatsTypes.INTERFACE |
              DomainStatsTypes.BLOCK,
            flags: ConnectGetAllDomainStatsFlags.NOWAIT,
          },
          { signal: callSignal },
        );
        const record = retStats[0];
        return record ? readMachineStats(record.params, Date.now()) : null;
      },
    );
  }

  async getNetworkXml(ref: NetworkRef, signal?: AbortSignal): Promise<string> {
    const uuid = uuidBytes(ref.uuid);
    return await this.registry.call(
      ref.hostId,
      { procedure: 'networkGetXmlDesc', ...READ, signal },
      async (client, callSignal) => {
        const { net } = await client.networkLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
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
        // Networks are few; one slot reads them one after the other.
        const read: (NetworkSummary | null)[] = [];
        for (const net of nets) {
          read.push(await this.readNetwork(client, callSignal, hostId, net));
        }
        return read;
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
        const read: (StoragePoolSummary | null)[] = [];
        for (const pool of listed) {
          read.push(await this.readPool(client, callSignal, hostId, pool));
        }
        return read;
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
        const { pool } = await client.storagePoolLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        const { vols } = await client.storagePoolListAllVolumes(
          { pool, needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        const read: (VolumeSummary | null)[] = [];
        for (const vol of vols) {
          read.push(
            await this.readVolume(
              client,
              callSignal,
              hostId,
              normalizedPoolUuid,
              vol,
            ),
          );
        }
        return read;
      },
    );
    return volumes.flatMap((volume) => (volume ? [volume] : []));
  }

  private async readMachine(
    client: LibvirtClient,
    signal: AbortSignal,
    hostId: HostId,
    dom: NonnullDomain,
    pendingFlags:
      | { persistent: boolean; autostart: boolean }
      | Promise<{ persistent: boolean; autostart: boolean }>,
  ): Promise<MachineDetail> {
    const uuid = formatUuid(dom.uuid);
    const [state, { xml }, flags] = await Promise.all([
      client.domainGetState({ dom, flags: 0 }, { signal }),
      client.domainGetXmlDesc({ dom, flags: NO_XML_FLAGS }, { signal }),
      pendingFlags,
    ]);
    const facts: MachineXmlFacts | null = readOrNull(
      `machine ${uuid}`,
      hostId,
      () => readMachineXml(xml),
    );
    return {
      hostId,
      uuid,
      name: dom.name,
      ...machineStateOf(state.state, state.reason),
      vcpus: facts?.vcpus ?? null,
      memoryBytes: facts?.memoryBytes ?? null,
      firmware: facts?.firmware ?? null,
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
