import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ConnectListAllDomainsFlags,
  DomainState,
  DomainXMLFlags,
  ErrorNumber,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { callOn, libvirtError } from '../testing/fake-libvirt';
import { readFixture } from '../testing/read-fixture';
import { LibvirtInventoryService } from './libvirt-inventory.service';
import { parseUuid } from './uuid';

const WIN = 'e3a8c4d9-5b27-4f10-a6c3-9d8e7f6a5b40';
const BROKEN = '00000000-0000-4000-8000-00000000dead';
const POOL = '22222222-3333-4444-8555-666666666666';
const GONE = '11111111-2222-4333-8444-555555555555';

const domain = (name: string, uuid: string): NonnullDomain => ({
  name,
  uuid: parseUuid(uuid) as Uint8Array,
  id: -1,
});

const domains = [
  domain('win11-desktop', WIN),
  domain('broken', BROKEN),
  domain('gone', GONE),
];

const volumes = {
  vols: [
    { pool: 'images', name: 'disk.qcow2', key: '/images/disk.qcow2' },
    { pool: 'images', name: 'broken.img', key: '/images/broken.img' },
  ],
  ret: 2,
};

/** The name libvirt knows a handle by: like the daemon, it reads the UUID only. */
const nameOf = (dom: NonnullDomain) =>
  domains.find((known) => Buffer.compare(known.uuid, dom.uuid) === 0)?.name;

describe('LibvirtInventoryService', () => {
  const xmlFlags: number[] = [];
  /** What the next start uses; the same as now while it is null. */
  let storedXml: (() => string) | null = null;
  const client = {
    connectListAllDomains: vi.fn(async ({ flags }: { flags: number }) => {
      if (flags === ConnectListAllDomainsFlags.PERSISTENT) {
        return { domains: domains.slice(0, 2), ret: 2 };
      }
      if (flags === ConnectListAllDomainsFlags.AUTOSTART) {
        return { domains: [domains[1]], ret: 1 };
      }
      return { domains, ret: domains.length };
    }),
    domainGetState: vi.fn(async ({ dom }: { dom: NonnullDomain }) => {
      if (nameOf(dom) === 'gone') throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
      return nameOf(dom) === 'broken'
        ? { state: DomainState.PAUSED, reason: 5 }
        : { state: DomainState.RUNNING, reason: 1 };
    }),
    domainGetXmlDesc: vi.fn(
      async ({ dom, flags }: { dom: NonnullDomain; flags: number }) => {
        xmlFlags.push(flags);
        if (flags === DomainXMLFlags.INACTIVE && storedXml)
          return { xml: storedXml() };
        return {
          xml: readFixture(
            nameOf(dom) === 'broken'
              ? 'machines/malformed.xml'
              : 'machines/windows-11-tpm-secure-boot.xml',
          ),
        };
      },
    ),
    domainLookupByUuid: vi.fn(async ({ uuid }: { uuid: Uint8Array }) => {
      const found = domains.find((dom) => Buffer.compare(dom.uuid, uuid) === 0);
      if (!found) throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
      return { dom: found };
    }),
    domainIsPersistent: vi.fn(async () => ({ persistent: 1 })),
    domainGetAutostart: vi.fn(async () => ({ autostart: 0 })),
    storagePoolListAllVolumes: vi.fn(
      async ({ pool }: { pool: { uuid: Uint8Array } }) => {
        if (Buffer.compare(pool.uuid, parseUuid(POOL) as Uint8Array) !== 0) {
          throw libvirtError(ErrorNumber.ERR_NO_STORAGE_POOL);
        }
        return volumes;
      },
    ),
    storageVolGetXmlDesc: vi.fn(async ({ vol }: { vol: { name: string } }) => ({
      xml:
        vol.name === 'broken.img'
          ? '<volume><name>broken'
          : readFixture('volumes/qcow2.xml'),
    })),
    connectListAllNetworks: vi.fn(async () => ({
      nets: [
        { name: 'default', uuid: parseUuid(GONE) as Uint8Array },
        { name: 'odd', uuid: parseUuid(BROKEN) as Uint8Array },
      ],
      ret: 2,
    })),
    networkIsActive: vi.fn(async () => ({ active: 1 })),
    networkGetAutostart: vi.fn(async () => ({ autostart: 1 })),
    networkGetXmlDesc: vi.fn(async ({ net }: { net: { name: string } }) => ({
      xml: net.name === 'odd' ? 'nope' : readFixture('networks/nat.xml'),
    })),
    connectListAllStoragePools: vi.fn(async () => ({
      pools: [{ name: 'images', uuid: parseUuid(POOL) as Uint8Array }],
      ret: 1,
    })),
    storagePoolGetInfo: vi.fn(async () => ({
      state: 2,
      capacity: 100n,
      allocation: 40n,
      available: 60n,
    })),
    nodeGetInfo: vi.fn(async () => ({ cpus: 8 })),
    nodeGetCpuStats: vi.fn(async ({ nparams }: { nparams: number }) => ({
      params:
        nparams === 0
          ? []
          : [
              { field: 'kernel', value: 11n },
              { field: 'user', value: 22n },
              { field: 'idle', value: 33n },
              { field: 'iowait', value: 44n },
            ],
      nparams: 4,
    })),
    nodeGetMemoryStats: vi.fn(async ({ nparams }: { nparams: number }) => ({
      params:
        nparams === 0
          ? []
          : [
              { field: 'total', value: 1000n },
              { field: 'free', value: 400n },
              { field: 'buffers', value: 50n },
            ],
      nparams: 3,
    })),
    storagePoolGetAutostart: vi.fn(async () => ({ autostart: 0 })),
    storagePoolGetXmlDesc: vi.fn(async () => ({ xml: '<pool type="x">' })),
  };
  const calls = {
    // The real host maps errors; so does this stand-in.
    call: vi.fn(async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    }),
  };
  const service = new LibvirtInventoryService(calls as never);

  beforeEach(() => {
    xmlFlags.length = 0;
    calls.call.mockClear();
  });

  it('reads machines with their state, flags and XML facts', async () => {
    const { machines } = await service.readHostSnapshot('h1');
    expect(machines.map(({ uuid }) => uuid)).toEqual([WIN, BROKEN]);
    expect(machines[0]).toMatchObject({
      hostId: 'h1',
      uuid: WIN,
      name: 'win11-desktop',
      state: 'running',
      stateReason: 'booted',
      vcpus: 8,
      memoryBytes: 16 * 1024 ** 3,
      firmware: { type: 'uefi', secureBoot: true },
      osId: 'http://microsoft.com/win/11',
      autostart: false,
      persistent: true,
    });
  });

  it('reads the host resources, counting fields first and using 0 for a field the driver omits', async () => {
    const resources = await service.readHostResources('h1');
    expect(resources).toMatchObject({
      cpuCount: 8,
      cpu: { userNs: 22, kernelNs: 11, idleNs: 33, iowaitNs: 44 },
      memory: { totalKib: 1000, freeKib: 400, buffersKib: 50, cachedKib: 0 },
    });
    expect(client.nodeGetCpuStats).toHaveBeenCalledWith(
      { cpuNum: -1, nparams: 0, flags: 0 },
      expect.anything(),
    );
    expect(client.nodeGetMemoryStats).toHaveBeenCalledWith(
      { nparams: 3, cellNum: -1, flags: 0 },
      expect.anything(),
    );
  });

  it('reads on the event connection for a host snapshot, but storage pools on their own lane', async () => {
    const lanes = () =>
      calls.call.mock.calls.map(
        ([options]) => (options as { lane?: string }).lane,
      );

    await service.listNetworks('h1');
    await service.listStoragePools('h1');
    expect(new Set(lanes())).toEqual(new Set(['read', 'pools']));

    calls.call.mockClear();
    await service.readHostSnapshot('h1');
    expect(new Set(lanes())).toEqual(new Set(['events', 'pools']));
  });

  it('reads a machine whose XML does not parse with its identity, state and a warning', async () => {
    const { machines } = await service.readHostSnapshot('h1');
    expect(machines[1]).toMatchObject({
      hostId: 'h1',
      uuid: BROKEN,
      name: 'broken',
      state: 'paused',
      stateReason: 'io-error',
      vcpus: null,
      memoryBytes: null,
      firmware: null,
      osId: null,
      autostart: true,
      persistent: true,
      warning: { code: 'xml-unreadable', message: expect.any(String) },
    });
  });

  it('says when a running machine starts with other settings next time', async () => {
    const needed = async () =>
      (await service.getMachine({ hostId: 'h1', uuid: WIN })).restartNeeded;
    const stored = readFixture('machines/windows-11-tpm-secure-boot.xml');
    await expect(needed()).resolves.toBeUndefined();

    storedXml = () => stored.replace('>8</vcpu>', '>32</vcpu>');
    await expect(needed()).resolves.toBe(true);

    // The list does without the answer when the stored one cannot be read.
    storedXml = () => {
      throw libvirtError(ErrorNumber.ERR_OPERATION_INVALID);
    };
    await expect(needed()).resolves.toBeUndefined();
    storedXml = null;
  });

  it('skips a machine that disappears between the list and its read', async () => {
    const { machines } = await service.readHostSnapshot('h1');
    expect(machines.map(({ name }) => name)).not.toContain('gone');
  });

  it('gives a detail with empty devices and a warning when the XML does not parse', async () => {
    const detail = await service.getMachine({ hostId: 'h1', uuid: BROKEN });
    expect(detail).toMatchObject({
      name: 'broken',
      state: 'paused',
      disks: [],
      interfaces: [],
      graphics: [],
      warning: { code: 'xml-unreadable' },
    });
  });

  it('never asks libvirt for secure XML', async () => {
    await service.readHostSnapshot('h1');
    await service.getMachine({ hostId: 'h1', uuid: WIN });
    await service.getMachineXml({ hostId: 'h1', uuid: WIN });
    // Both XML reads are pipelined with the state read, so a machine that vanishes still costs them.
    expect(xmlFlags).toHaveLength(9);
    expect(xmlFlags.some((flags) => flags & DomainXMLFlags.SECURE)).toBe(false);
  });

  it('answers NotFound for a machine that does not exist or a UUID that is not one', async () => {
    await expect(
      service.getMachine({
        hostId: 'h1',
        uuid: '99999999-2222-4333-8444-555555555555',
      }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    calls.call.mockClear();
    await expect(
      service.getMachineXml({ hostId: 'h1', uuid: 'not-a-uuid' }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    await expect(
      service.listVolumes('h1', 'also-not-a-uuid'),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(calls.call).not.toHaveBeenCalled();
  });

  it('answers NotFound for a storage pool that does not exist', async () => {
    await expect(service.listVolumes('h1', GONE)).rejects.toMatchObject({
      kind: 'NotFound',
    });
  });

  it('lists a network or pool whose XML does not parse with its state and a warning', async () => {
    const networks = await service.listNetworks('h1');
    expect(networks[0]).toMatchObject({
      name: 'default',
      state: 'active',
      autostart: true,
      forward: 'nat',
      bridge: 'virbr0',
    });
    expect(networks[1]).toMatchObject({
      name: 'odd',
      state: 'active',
      forward: null,
      bridge: null,
      ipRanges: [],
      warning: { code: 'xml-unreadable' },
    });
    await expect(service.listStoragePools('h1')).resolves.toEqual([
      expect.objectContaining({
        name: 'images',
        state: 'running',
        capacityBytes: 100,
        allocationBytes: 40,
        availableBytes: 60,
        type: null,
        path: null,
        warning: { code: 'xml-unreadable', message: expect.any(String) },
      }),
    ]);
  });

  it('lists no networks and pools on a host without their drivers, but reports other failures', async () => {
    const lists = [
      [client.connectListAllNetworks, () => service.listNetworks('h1')],
      [client.connectListAllStoragePools, () => service.listStoragePools('h1')],
    ] as const;
    for (const [list, read] of lists) {
      list.mockRejectedValueOnce(libvirtError(ErrorNumber.ERR_NO_SUPPORT));
      await expect(read()).resolves.toEqual([]);
      list.mockRejectedValueOnce(libvirtError(ErrorNumber.ERR_ACCESS_DENIED));
      await expect(read()).rejects.toMatchObject({ kind: 'Denied' });
    }
  });

  it('lists volumes by pool UUID and name, with a warning for one whose XML does not parse', async () => {
    const volumes = await service.listVolumes('h1', POOL.toUpperCase());
    expect(volumes).toEqual([
      {
        hostId: 'h1',
        poolUuid: POOL,
        name: 'disk.qcow2',
        format: 'qcow2',
        capacityBytes: 107374182400,
        allocationBytes: 21474836480,
      },
      {
        hostId: 'h1',
        poolUuid: POOL,
        name: 'broken.img',
        format: null,
        capacityBytes: null,
        allocationBytes: null,
        warning: { code: 'xml-unreadable', message: expect.any(String) },
      },
    ]);
  });
});
