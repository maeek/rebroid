import type { ConfigService } from '@nestjs/config';
import {
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { LibvirtConsoleService } from '../console/libvirt-console.service';
import { LibvirtMachineDefinitionService } from '../definition/libvirt-machine-definition.service';
import type { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { LibvirtMachineInsightsService } from '../insights/libvirt-machine-insights.service';
import { LibvirtNetworkConfigService } from '../networks/libvirt-network-config.service';
import { LibvirtMachineProvisioningService } from '../provisioning/libvirt-machine-provisioning.service';
import { LibvirtMachineSnapshotsService } from '../snapshots/libvirt-machine-snapshots.service';
import { LibvirtMachineStorageService } from '../storage/libvirt-machine-storage.service';
import { fakeDomainCapabilities } from '../testing/fake-domain-capabilities';
import { libvirtError } from '../testing/fake-libvirt';
import { overLatency } from '../testing/round-trips';
import { LibvirtMachineTuningService } from '../tuning/libvirt-machine-tuning.service';
import { ullongParam } from '../tuning/typed-params';
import { READ_CONCURRENCY, SLOW_CONCURRENCY } from './read-calls';
import { parseUuid } from './uuid';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const uuid = parseUuid(UUID) as Uint8Array;
const pool = { name: 'images', uuid };

const DEVICES = 70;
const SNAPSHOTS = 5;

const xml = `<domain type='kvm' id='4'>
  <name>vm</name>
  <memory unit='KiB'>1048576</memory>
  <vcpu>2</vcpu>
  <os><type arch='x86_64' machine='pc-q35-6.2'>hvm</type></os>
  <devices>
    <emulator>/usr/bin/qemu-system-x86_64</emulator>
    <disk type='file' device='disk'><source file='/images/a.qcow2'/><target dev='vda' bus='virtio'/></disk>
    <disk type='file' device='disk'><source file='/images/b.qcow2'/><target dev='vdb' bus='virtio'/></disk>
    <disk type='volume' device='disk'><source pool='images' volume='c.qcow2'/><target dev='vdc' bus='virtio'/></disk>
    <disk type='file' device='cdrom'><target dev='sda' bus='sata'/><readonly/></disk>
    <interface type='network'><mac address='52:54:00:00:00:01'/><source network='default'/></interface>
  </devices>
</domain>`;

/** Answers a machine's calls; a test makes the machine missing, off or transient. */
const machine = {
  dom: { name: 'vm', uuid, id: 4 } as NonnullDomain,
  persistent: 1,
  /** Set to fail every call about the machine except the lookup. */
  othersFailWith: null as number | null,
  missing: false,
  noStoredXml: false,
  networkActive: 1,
};

let secureReads = 0;

const about =
  <Args extends unknown[], T>(read: (...args: Args) => T) =>
  async (...args: Args): Promise<T> => {
    if (machine.othersFailWith !== null)
      throw libvirtError(machine.othersFailWith);
    if (machine.missing) throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
    return read(...args);
  };

const twoPhase = (params: TypedParam[]) =>
  about(({ nparams }: { nparams: number }) => ({
    params: nparams === 0 ? [] : params,
    nparams: params.length,
  }));

const fake = {
  domainLookupByUuid: async () => {
    if (machine.missing) throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
    return { dom: machine.dom };
  },
  domainIsPersistent: about(() => ({ persistent: machine.persistent })),
  domainGetXmlDesc: about(({ flags }: { flags: number }) => {
    if (flags & DomainXMLFlags.SECURE) secureReads += 1;
    if (machine.noStoredXml && flags & DomainXMLFlags.INACTIVE)
      throw libvirtError(ErrorNumber.ERR_OPERATION_INVALID);
    return { xml };
  }),
  domainGetDiskErrors: about(() => ({ errors: [], nerrors: 0 })),
  domainGetBlockInfo: about(() => ({
    capacity: 2n,
    allocation: 1n,
    physical: 1n,
  })),
  domainGetBlockJobInfo: about(() => ({
    found: 0,
    type: 0,
    bandwidth: 0n,
    cur: 0n,
    end: 0n,
  })),
  domainGetJobStats: about(() => ({ type: 0, params: [] })),
  domainMemoryStats: about(() => ({ stats: [] })),
  domainGetMessages: about(() => ({ msgs: [] })),
  domainGetGuestInfo: about(() => ({ params: [] })),
  domainInterfaceAddresses: about(() => ({ ifaces: [] })),
  connectGetDomainCapabilities: async () => ({
    capabilities: fakeDomainCapabilities,
  }),
  domainListAllCheckpoints: about(() => ({
    checkpoints: ['c1', 'c2', 'c3'].map((name) => ({
      name,
      dom: machine.dom,
    })),
    ret: 3,
  })),
  domainCheckpointGetXmlDesc: about(
    ({ checkpoint }: { checkpoint: { name: string } }) => ({
      xml: `<domaincheckpoint><name>${checkpoint.name}</name></domaincheckpoint>`,
    }),
  ),
  domainListAllSnapshots: about(() => ({
    snapshots: Array.from({ length: SNAPSHOTS }, (_, index) => ({
      name: `s${index}`,
      dom: machine.dom,
    })),
    ret: SNAPSHOTS,
  })),
  domainHasCurrentSnapshot: about(() => ({ result: 1 })),
  domainSnapshotCurrent: about(() => ({
    snap: { name: 's1', dom: machine.dom },
  })),
  domainSnapshotGetXmlDesc: about(({ snap }: { snap: { name: string } }) => ({
    xml: `<domainsnapshot><name>${snap.name}</name></domainsnapshot>`,
  })),
  nodeGetCpuMap: async () => ({
    cpumap: new Uint8Array([0b1111]),
    online: 4,
    ret: 4,
  }),
  nodeGetCellsFreeMemory: async () => ({ cells: [1n] }),
  nodeGetFreePages: async () => ({ counts: [1n] }),
  domainGetVcpusFlags: about(() => ({ num: 2 })),
  domainGetVcpuPinInfo: about(({ ncpumaps }: { ncpumaps: number }) => ({
    cpumaps: new Uint8Array(ncpumaps),
    num: ncpumaps,
  })),
  domainGetVcpus: about(() => ({ info: [], cpumaps: new Uint8Array() })),
  domainGetEmulatorPinInfo: about(() => ({
    cpumaps: new Uint8Array([1]),
    ret: 1,
  })),
  domainGetIothreadInfo: about(() => ({ info: [], ret: 0 })),
  domainGetSchedulerType: about(() => ({ type: 'posix', nparams: 1 })),
  domainGetSchedulerParametersFlags: about(() => ({
    params: [ullongParam('cpu_shares', 1024)],
  })),
  domainGetMemoryParameters: twoPhase([ullongParam('soft_limit', 1)]),
  domainGetNumaParameters: twoPhase([ullongParam('unknown', 1)]),
  domainGetInterfaceParameters: twoPhase([ullongParam('unknown', 1)]),
  domainGetBlockIoTune: twoPhase([ullongParam('total_iops_sec', 5)]),
  connectListAllNodeDevices: async () => ({
    devices: Array.from({ length: DEVICES }, (_, index) => ({
      name: `usb_${index}`,
    })),
  }),
  nodeDeviceGetXmlDesc: async ({ name }: { name: string }) => ({
    xml: `<device><name>${name}</name><capability type="usb_device"><bus>1</bus><device>4</device><vendor id="0x1234"/><product id="0x5678">Keyboard</product></capability></device>`,
  }),
  storageVolLookupByPath: async ({ path }: { path: string }) => ({
    vol: { pool: 'images', name: path.slice('/images/'.length), key: path },
  }),
  storagePoolLookupByName: async () => ({ pool }),
  storageVolLookupByName: async ({ name }: { name: string }) => ({
    vol: { pool: 'images', name, key: name },
  }),
  storagePoolLookupByVolume: async () => ({ pool }),
  storageVolGetInfo: async () => ({ type: 0, capacity: 7n, allocation: 1n }),
  storageVolGetPath: async ({ vol }: { vol: { name: string } }) => ({
    name: `/images/${vol.name}`,
  }),
  networkLookupByUuid: async () => ({ net: { name: 'default', uuid } }),
  networkIsActive: async () => ({ active: machine.networkActive }),
  networkGetXmlDesc: async () => ({ xml: '<network/>' }),
  networkGetDhcpLeases: async () => ({ leases: [], ret: 0 }),
};

/** Runs one read over the latency link and reports what it cost and returned. */
const measure = async <T>(
  read: (registry: LibvirtHostRegistry) => Promise<T>,
) => {
  const { client, trips } = overLatency(fake);
  const registry = {
    connection: () => ({
      host: { kind: 'local' },
      state: {
        state: 'connected',
        info: { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' },
      },
    }),
    call: async (
      _hostId: string,
      _options: unknown,
      fn: HostCallFunction<unknown>,
    ) => {
      try {
        return await fn(
          client as unknown as LibvirtClient,
          new AbortController().signal,
        );
      } catch (error) {
        throw mapLibvirtError(error);
      }
    },
  } as unknown as LibvirtHostRegistry;
  const outcome = await read(registry).then(
    (value) => ({ value, error: null }),
    (error: unknown) => ({ value: null, error }),
  );
  return { ...outcome, ...trips };
};

type Read = (registry: LibvirtHostRegistry) => Promise<unknown>;

const insights = (registry: LibvirtHostRegistry) =>
  new LibvirtMachineInsightsService(registry);
const storage = (registry: LibvirtHostRegistry) =>
  new LibvirtMachineStorageService(registry);
const networks = (registry: LibvirtHostRegistry) =>
  new LibvirtNetworkConfigService(registry);
const consoles = (registry: LibvirtHostRegistry) =>
  new LibvirtConsoleService(
    registry,
    { getOrThrow: () => ['/run'] } as unknown as ConfigService,
    null as never,
  );

interface Case {
  read: Read;
  /** The round trips the read may take; what they were before calls were sent together. */
  max: number;
  before: number;
}

const machineReads: Record<string, Case> = {
  // Calls that may wait for QEMU go out three at a time.
  health: { read: (r) => insights(r).health(ref), max: 3, before: 11 },
  guest: { read: (r) => insights(r).guest(ref), max: 2, before: 6 },
  compatibility: {
    read: (r) => insights(r).compatibility(ref),
    max: 2,
    before: 4,
  },
  'pending changes': {
    read: (r) => insights(r).pendingChanges(ref),
    max: 1,
    before: 3,
  },
  // Block limits of four disks, asked for in two steps and three at a time.
  tuning: {
    read: (r) => new LibvirtMachineTuningService(r).readTuning(ref),
    max: 7,
    before: 10,
  },
  disks: { read: (r) => storage(r).listDisks(ref), max: 3, before: 8 },
  'block job': {
    read: (r) => storage(r).blockJobInfo(ref, 'vda'),
    max: 2,
    before: 3,
  },
  'job statistics': {
    read: (r) => storage(r).jobStats(ref),
    max: 1,
    before: 2,
  },
  checkpoints: {
    read: (r) => storage(r).listCheckpoints(ref),
    max: 2,
    before: 5,
  },
  snapshots: {
    read: (r) => new LibvirtMachineSnapshotsService(r).list(ref),
    max: 2,
    before: 9,
  },
  // The domain, the pool of a disk that names one, its volume, the volume's facts.
  removal: {
    read: (r) => new LibvirtMachineProvisioningService(r).removalDisks(ref),
    max: 4,
    before: 12,
  },
  // The run id is read before and after the XML, so these stay in sequence.
  console: { read: (r) => consoles(r).getConsoleInfo(ref), max: 3, before: 3 },
};

const otherReads: Record<string, Case> = {
  // The list, then 70 devices, 32 at once.
  'host devices': {
    read: (r) => new LibvirtMachineDefinitionService(r).hostDevices(ref),
    max: 4,
    before: 10,
  },
  'DHCP leases': {
    read: (r) => networks(r).dhcpLeases(ref),
    max: 1,
    before: 2,
  },
  network: { read: (r) => networks(r).read(ref), max: 1, before: 4 },
};

const named = (cases: Record<string, Case>) =>
  Object.entries(cases).map(([name, value]) => ({ name, ...value }));

describe('round trips of the machine page reads', () => {
  beforeEach(() => {
    machine.dom = { name: 'vm', uuid, id: 4 };
    machine.persistent = 1;
    machine.othersFailWith = null;
    machine.missing = false;
    secureReads = 0;
  });

  it.each(named({ ...machineReads, ...otherReads }))(
    '$name takes at most $max (was $before)',
    async ({ read, max }) => {
      const { waves, error } = await measure(read);

      expect(error).toBeNull();
      expect(waves).toHaveLength(max);
      expect(Math.max(...waves)).toBeLessThanOrEqual(READ_CONCURRENCY);
    },
  );

  it.each(named(machineReads))(
    '$name answers NotFound for a machine that is gone, after one round trip',
    async ({ read }) => {
      machine.missing = true;

      const { waves, error } = await measure(read);

      expect(error).toMatchObject({ kind: 'NotFound' });
      expect(waves).toHaveLength(1);
    },
  );

  it.each(
    ['health', 'compatibility', 'pending changes', 'tuning', 'disks'].map(
      (name) => ({ name, read: machineReads[name].read }),
    ),
  )(
    '$name reports the lookup when other calls of the round trip fail too',
    async ({ read }) => {
      machine.missing = true;
      machine.othersFailWith = ErrorNumber.ERR_INTERNAL_ERROR;

      const { error } = await measure(read);

      expect(error).toMatchObject({ kind: 'NotFound' });
    },
  );

  it('sends no call that needs a run to a machine that is off', async () => {
    machine.dom = { ...machine.dom, id: -1 };

    const guest = await measure(machineReads.guest.read);
    const health = await measure(machineReads.health.read);
    const disks = await measure(machineReads.disks.read);

    expect(guest.procedures).toEqual([['domainLookupByUuid']]);
    expect(health.procedures[1]).not.toContain('domainGetDiskErrors');
    expect(health.procedures[1]).not.toContain('domainMemoryStats');
    expect(disks.procedures[1]).not.toContain('domainGetBlockJobInfo');
  });

  it('ignores a failed read that turned out not to be needed', async () => {
    // A driver that has no stored XML for a transient machine.
    machine.persistent = 0;
    machine.noStoredXml = true;
    try {
      for (const name of ['compatibility', 'pending changes', 'tuning']) {
        const { error } = await measure(machineReads[name].read);
        expect(error).toBeNull();
      }
    } finally {
      machine.noStoredXml = false;
    }
  });

  it('finds the volume of every disk of a removal, in the order of the XML', async () => {
    const { value } = await measure(machineReads.removal.read);

    const volume = (name: string) => ({
      poolUuid: UUID,
      poolName: 'images',
      name,
      capacityBytes: 7,
      path: `/images/${name}`,
    });
    expect(value).toEqual([
      expect.objectContaining({ target: 'vda', volume: volume('a.qcow2') }),
      expect.objectContaining({ target: 'vdb', volume: volume('b.qcow2') }),
      expect.objectContaining({ target: 'vdc', volume: volume('c.qcow2') }),
      expect.objectContaining({ target: 'sda', source: null, volume: null }),
    ]);
  });

  it('gives a network that is off no live side', async () => {
    const active = await measure(otherReads.network.read);
    machine.networkActive = 0;
    const off = await measure(otherReads.network.read);
    machine.networkActive = 1;

    expect(active.value).toMatchObject({ name: 'default', live: '<network/>' });
    expect(off.value).toMatchObject({ active: false, live: null });
  });

  it.each(['health', 'disks', 'tuning', 'removal'])(
    '%s leaves the connection room for other machines while its machine hangs',
    async (name) => {
      const waiting: string[] = [];
      const hung = Object.fromEntries(
        [
          'domainGetDiskErrors',
          'domainMemoryStats',
          'domainGetBlockInfo',
          'domainGetBlockJobInfo',
          'domainGetBlockIoTune',
          'domainGetIothreadInfo',
          'storageVolGetInfo',
        ].map((procedure) => [
          procedure,
          () => {
            waiting.push(procedure);
            return new Promise<never>(() => undefined);
          },
        ]),
      );
      const client = { ...fake, ...hung } as unknown as LibvirtClient;
      const registry = {
        call: (_id: string, _options: unknown, fn: HostCallFunction<unknown>) =>
          fn(client, new AbortController().signal),
      } as unknown as LibvirtHostRegistry;

      void machineReads[name].read(registry);
      for (let turn = 0; turn < 20; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }

      expect(waiting).toHaveLength(SLOW_CONCURRENCY);
    },
  );

  it('asks for secure XML in the console read only', async () => {
    for (const [name, { read }] of Object.entries(machineReads)) {
      if (name !== 'console') await measure(read);
    }
    expect(secureReads).toBe(0);

    await measure(machineReads.console.read);
    expect(secureReads).toBe(1);
  });
});
