import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { LibvirtInventoryPort } from '../contracts/libvirt-inventory.port';
import type { HostId } from '../contracts/libvirt-host';
import type {
  SeedHost,
  SeedMachine,
  SeedNetwork,
  SeedPool,
} from './inventory-seed';

const MIB = 1024 * 1024;
const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What a binding hands the suite: the port under test and what each host was seeded with. */
export interface InventoryContractWorld {
  inventory: LibvirtInventoryPort;
  /**
   * Two hosts that hold different objects (see `seedHosts`). The suite finds
   * their objects by UUID, so a host may hold more than the seed.
   */
  hosts: readonly [SeedHost, SeedHost];
  /** An id that is no host's. */
  unknownHostId: HostId;
  /** Called after the suite's last test. */
  dispose?: () => Promise<void>;
}

const machineSummaryOf = (host: SeedHost, machine: SeedMachine) => ({
  hostId: host.id,
  uuid: machine.uuid,
  name: machine.name,
  state: machine.state,
  vcpus: machine.vcpus,
  memoryBytes: machine.memoryMiB * MIB,
  firmware: { type: 'bios', secureBoot: false },
  osId: null,
  autostart: machine.autostart,
  persistent: machine.persistent,
});

const machineDetailOf = (host: SeedHost, machine: SeedMachine) => ({
  ...machineSummaryOf(host, machine),
  disks: machine.disks.map((disk) => ({
    target: disk.target,
    bus: disk.bus,
    device: disk.device,
    source: { kind: 'file', path: disk.file },
  })),
  interfaces: machine.interfaces.map((nic) => ({
    mac: nic.mac,
    model: nic.model,
    attachment: { kind: 'network', network: nic.network },
  })),
  graphics: machine.graphics.map((graphics) => ({
    type: graphics.type,
    listen: expect.objectContaining({
      kind: 'address',
      address: graphics.address,
    }),
  })),
});

const networkOf = (host: SeedHost, network: SeedNetwork) => ({
  hostId: host.id,
  uuid: network.uuid,
  name: network.name,
  state: network.active ? 'active' : 'inactive',
  autostart: network.autostart,
  forward: network.forward,
  bridge: network.bridge,
  ipRanges: network.ip
    ? [
        {
          family: 'ipv4',
          address: network.ip.address,
          prefix: network.ip.prefix,
          dhcpRanges: network.ip.dhcp ? [network.ip.dhcp] : [],
        },
      ]
    : [],
});

const poolOf = (host: SeedHost, pool: SeedPool) => ({
  hostId: host.id,
  uuid: pool.uuid,
  name: pool.name,
  state: pool.active ? 'running' : 'inactive',
  autostart: pool.autostart,
  type: pool.type,
  path: pool.path,
});

const MACHINE_KEYS = [
  'hostId',
  'uuid',
  'name',
  'state',
  'stateReason',
  'vcpus',
  'memoryBytes',
  'firmware',
  'osId',
  'autostart',
  'persistent',
];
const NETWORK_KEYS = [
  'hostId',
  'uuid',
  'name',
  'state',
  'autostart',
  'forward',
  'bridge',
  'ipRanges',
];
const POOL_KEYS = [
  'hostId',
  'uuid',
  'name',
  'state',
  'autostart',
  'capacityBytes',
  'allocationBytes',
  'availableBytes',
  'type',
  'path',
];
const VOLUME_KEYS = [
  'hostId',
  'poolUuid',
  'name',
  'format',
  'capacityBytes',
  'allocationBytes',
];

/** Every key is present (a value, or null), none is undefined. */
const expectFields = (value: object, keys: readonly string[]) => {
  for (const key of keys) {
    expect(value).toHaveProperty([key]);
    expect((value as Record<string, unknown>)[key]).not.toBeUndefined();
  }
};

const byUuid = <T extends { uuid: string }>(
  items: readonly T[],
  uuid: string,
) => items.find((item) => item.uuid === uuid);

/**
 * The read contract of `LibvirtInventoryPort`: ids, fields, `NotFound` for
 * each call and isolation between hosts. It runs against any binding of the
 * port: `createWorld` builds one (and seeds it); the real adapter against
 * libvirt test daemons and the in-memory fake run the same tests, so the fake
 * cannot drift from libvirt.
 */
export const describeInventoryContract = (
  name: string,
  createWorld: () => Promise<InventoryContractWorld>,
) => {
  describe(`inventory contract: ${name}`, () => {
    let world: InventoryContractWorld;
    let hostA: SeedHost;
    let hostB: SeedHost;

    beforeAll(async () => {
      world = await createWorld();
      [hostA, hostB] = world.hosts;
      expect(hostA.id).not.toBe(hostB.id);
    });

    afterAll(async () => {
      await world?.dispose?.();
    });

    const each =
      (run: (host: SeedHost, other: SeedHost) => Promise<void>) => async () => {
        await run(hostA, hostB);
        await run(hostB, hostA);
      };

    describe('machines', () => {
      it(
        'reads every seeded machine with its ids and all fields',
        each(async (host) => {
          const { machines } = await world.inventory.readHostSnapshot(host.id);
          expect(new Set(machines.map(({ uuid }) => uuid)).size).toBe(
            machines.length,
          );
          for (const machine of machines) {
            expectFields(machine, MACHINE_KEYS);
            expect(machine.uuid).toMatch(CANONICAL_UUID);
            expect(machine.hostId).toBe(host.id);
          }
          for (const seeded of host.machines) {
            const listed = byUuid(machines, seeded.uuid);
            expect(listed).toMatchObject(machineDetailOf(host, seeded));
            expect(listed?.warning).toBeUndefined();
          }
        }),
      );

      it(
        'gives the detail of each machine with disks, interfaces and graphics',
        each(async (host) => {
          for (const seeded of host.machines) {
            const detail = await world.inventory.getMachine({
              hostId: host.id,
              uuid: seeded.uuid,
            });
            expect(detail).toMatchObject(machineDetailOf(host, seeded));
            expectFields(detail, [
              ...MACHINE_KEYS,
              'disks',
              'interfaces',
              'graphics',
            ]);
            expect(detail.warning).toBeUndefined();
          }
        }),
      );

      it(
        'reads machine XML for the right machine and without secrets',
        each(async (host) => {
          for (const seeded of host.machines) {
            const xml = await world.inventory.getMachineXml({
              hostId: host.id,
              uuid: seeded.uuid,
            });
            expect(xml).toContain('<domain');
            expect(xml).toContain(seeded.uuid);
            expect(xml).toContain(seeded.name);
            if (seeded.graphicsPassword) {
              expect(xml).not.toContain(seeded.graphicsPassword);
            }
          }
        }),
      );

      it('has a seeded console password to leave out of the XML', () => {
        expect(
          [...hostA.machines, ...hostB.machines].some(
            (machine) => machine.graphicsPassword,
          ),
        ).toBe(true);
      });
    });

    describe('networks', () => {
      it(
        'lists every seeded network with its ids and all fields',
        each(async (host) => {
          const networks = await world.inventory.listNetworks(host.id);
          for (const network of networks) {
            expectFields(network, NETWORK_KEYS);
            expect(network.uuid).toMatch(CANONICAL_UUID);
            expect(network.hostId).toBe(host.id);
          }
          for (const seeded of host.networks) {
            const listed = byUuid(networks, seeded.uuid);
            expect(listed).toMatchObject(networkOf(host, seeded));
            expect(listed?.warning).toBeUndefined();
          }
        }),
      );
    });

    describe('storage pools and volumes', () => {
      it(
        'lists every seeded pool with its ids and all fields',
        each(async (host) => {
          const pools = await world.inventory.listStoragePools(host.id);
          for (const pool of pools) {
            expectFields(pool, POOL_KEYS);
            expect(pool.uuid).toMatch(CANONICAL_UUID);
            expect(pool.hostId).toBe(host.id);
            expect(typeof pool.capacityBytes).toBe('number');
          }
          for (const seeded of host.pools) {
            expect(
              await world.inventory.getStoragePoolXml({
                hostId: host.id,
                uuid: seeded.uuid,
              }),
            ).toContain(seeded.uuid);
            const listed = byUuid(pools, seeded.uuid);
            expect(listed).toMatchObject(poolOf(host, seeded));
            expect(listed?.warning).toBeUndefined();
          }
        }),
      );

      it(
        'lists the volumes of a pool by pool UUID and name',
        each(async (host) => {
          for (const pool of host.pools.filter(({ active }) => active)) {
            const volumes = await world.inventory.listVolumes(
              host.id,
              pool.uuid,
            );
            for (const volume of volumes) {
              expectFields(volume, VOLUME_KEYS);
              expect(volume.poolUuid).toBe(pool.uuid);
              expect(volume.hostId).toBe(host.id);
            }
            expect(volumes.map(({ name }) => name)).toEqual(
              expect.arrayContaining(pool.volumes.map(({ name }) => name)),
            );
            for (const seeded of pool.volumes) {
              expect(
                volumes.find(({ name }) => name === seeded.name),
              ).toMatchObject({
                poolUuid: pool.uuid,
                format: seeded.format,
                capacityBytes: seeded.capacityBytes,
                allocationBytes: expect.any(Number),
              });
            }
          }
        }),
      );

      it(
        'reports InvalidState for the volumes of a pool that is not running',
        each(async (host) => {
          for (const pool of host.pools.filter(({ active }) => !active)) {
            await expect(
              world.inventory.listVolumes(host.id, pool.uuid),
            ).rejects.toMatchObject({ kind: 'InvalidState' });
          }
        }),
      );
    });

    describe('NotFound', () => {
      const notFound = { name: 'LibvirtAdapterError', kind: 'NotFound' };

      it('is what every call reports for a host that does not exist', async () => {
        const hostId = world.unknownHostId;
        const uuid = hostA.machines[0].uuid;
        await expect(
          world.inventory.readHostSnapshot(hostId),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.getMachine({ hostId, uuid }),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.getMachineXml({ hostId, uuid }),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.listNetworks(hostId),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.listStoragePools(hostId),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.listVolumes(hostId, hostA.pools[0].uuid),
        ).rejects.toMatchObject(notFound);
      });

      it('is what a machine or pool that does not exist reports', async () => {
        const missing = randomUUID();
        const hostId = hostA.id;
        await expect(
          world.inventory.getMachine({ hostId, uuid: missing }),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.getMachineXml({ hostId, uuid: missing }),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.listVolumes(hostId, missing),
        ).rejects.toMatchObject(notFound);
      });

      it('is what an id that is not a UUID reports', async () => {
        const hostId = hostA.id;
        await expect(
          world.inventory.getMachine({ hostId, uuid: 'not-a-uuid' }),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.getMachineXml({ hostId, uuid: '' }),
        ).rejects.toMatchObject(notFound);
        await expect(
          world.inventory.listVolumes(hostId, 'not-a-uuid'),
        ).rejects.toMatchObject(notFound);
      });

      it('never carries libvirt text or ids from the request in its message', async () => {
        const missing = randomUUID();
        const error = await world.inventory
          .getMachine({ hostId: hostA.id, uuid: missing })
          .catch((caught: unknown) => caught);
        expect((error as Error).message).not.toContain(missing);
        expect((error as Error).message).not.toMatch(/virDomain|libvirt/i);
      });
    });

    describe('hosts are isolated from each other', () => {
      it(
        "does not list one host's objects on the other",
        each(async (host, other) => {
          const { machines } = await world.inventory.readHostSnapshot(host.id);
          const networks = await world.inventory.listNetworks(host.id);
          const pools = await world.inventory.listStoragePools(host.id);
          for (const foreign of other.machines) {
            expect(byUuid(machines, foreign.uuid)).toBeUndefined();
          }
          for (const foreign of other.networks) {
            expect(byUuid(networks, foreign.uuid)).toBeUndefined();
          }
          for (const foreign of other.pools) {
            expect(byUuid(pools, foreign.uuid)).toBeUndefined();
          }
        }),
      );

      it(
        "does not find one host's objects by id on the other",
        each(async (host, other) => {
          const foreign = other.machines[0];
          const ref = { hostId: host.id, uuid: foreign.uuid };
          await expect(world.inventory.getMachine(ref)).rejects.toMatchObject({
            kind: 'NotFound',
          });
          await expect(
            world.inventory.getMachineXml(ref),
          ).rejects.toMatchObject({
            kind: 'NotFound',
          });
          const foreignPool = { hostId: host.id, uuid: other.pools[0].uuid };
          await expect(
            world.inventory.getStoragePoolXml(foreignPool),
          ).rejects.toMatchObject({ kind: 'NotFound' });
          await expect(
            world.inventory.listVolumes(host.id, other.pools[0].uuid),
          ).rejects.toMatchObject({ kind: 'NotFound' });
        }),
      );
    });

    describe('callers', () => {
      it('rejects with the abort reason of a signal that is already aborted', async () => {
        const reason = new Error('caller gave up');
        const signal = AbortSignal.abort(reason);
        await expect(
          world.inventory.readHostSnapshot(hostA.id, signal),
        ).rejects.toBe(reason);
        await expect(
          world.inventory.listNetworks(hostA.id, signal),
        ).rejects.toBe(reason);
        await expect(
          world.inventory.listStoragePools(hostA.id, signal),
        ).rejects.toBe(reason);
      });
    });
  });
};
