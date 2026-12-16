import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import { LIBVIRT_INVENTORY_EVENTS } from '../../libvirt/contracts/libvirt-inventory-events.port';
import { LIBVIRT_INVENTORY } from '../../libvirt/contracts/libvirt-inventory.port';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MACHINE_OWNERSHIP } from '../inventory/machine-ownership';
import { VirtualMachineEventStreamService } from '../stream/virtual-machine-event-stream.service';
import { HostInventoryController } from './host-inventory.controller';
import { HostsController } from './hosts.controller';
import { MachinesController } from './machines.controller';
import { VirtualMachineEventsController } from './events.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const db = seedA.machines[1];
const images = seedA.pools[0];

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };

const gatedControllers = [
  MachinesController,
  HostInventoryController,
  VirtualMachineEventsController,
];

interface Route {
  method: string;
  url: string;
}

/** Every route a controller declares, with path parameters filled in. */
const routesOf = (controller: new (...args: never[]) => object): Route[] => {
  const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
  const routes: Route[] = [];
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = (controller.prototype as Record<string, unknown>)[name];
    if (typeof handler !== 'function') continue;
    const path = Reflect.getMetadata(PATH_METADATA, handler) as
      string | undefined;
    const method = Reflect.getMetadata(METHOD_METADATA, handler) as
      RequestMethod | undefined;
    if (path === undefined || method === undefined) continue;
    const url = `/${[base, path].filter(Boolean).join('/')}`
      .replace(':hostId', 'a')
      .replace(':poolUuid', images.uuid)
      .replace(':uuid', web.uuid);
    routes.push({ method: RequestMethod[method], url });
  }
  return routes;
};

describe('virtual machines read API', () => {
  let server: NestFastifyApplication;
  let fake: InMemoryLibvirt;
  let featureEnabled: boolean;
  let owners: Record<string, string>;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
    owners = {
      [`a/${web.uuid}`]: 'alice',
      [`b/${seedB.machines[0].uuid}`]: 'bob',
    };
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    const module = await Test.createTestingModule({
      controllers: [HostsController, ...gatedControllers],
      providers: [
        InventoryReadModel,
        VirtualMachineEventStreamService,
        { provide: LIBVIRT_HOSTS, useValue: fake.hostsPort },
        { provide: LIBVIRT_INVENTORY, useValue: fake.inventoryPort },
        { provide: LIBVIRT_INVENTORY_EVENTS, useValue: fake.eventsPort },
        {
          provide: MACHINE_OWNERSHIP,
          useValue: {
            ownerOf: ({ hostId, uuid }: { hostId: string; uuid: string }) =>
              owners[`${hostId}/${uuid}`] ?? null,
          },
        },
        {
          provide: FeatureFlagsService,
          useValue: {
            assertEnabled: () => {
              if (!featureEnabled) {
                throw new FeatureDisabledException('feature.virtual-machines');
              }
            },
            isEnabled: () => featureEnabled,
            subscribe: () => () => undefined,
          },
        },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalGuards(
      new FeatureFlagsGuard(new Reflector(), module.get(FeatureFlagsService)),
    );
    server.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
    module.get(InventoryReadModel).onModuleInit();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  afterEach(() => server.close());

  const get = (url: string, headers: Record<string, string> = admin) =>
    server.inject({ method: 'GET', url, headers });

  describe('machines', () => {
    it('lists every machine of every host for `all`, with each host’s freshness', async () => {
      const response = await get('/virtual-machines/machines');

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.hosts).toEqual([
        expect.objectContaining({
          hostId: 'a',
          name: 'a',
          state: 'connected',
          available: true,
          stale: false,
          refreshedAt: expect.any(String),
        }),
        expect.objectContaining({ hostId: 'b', available: true }),
      ]);
      expect(body.machines).toHaveLength(5);
      expect(body.machines).toContainEqual(
        expect.objectContaining({
          hostId: 'a',
          uuid: web.uuid,
          name: 'a-web',
          state: 'running',
          vcpus: 2,
          memoryBytes: 1024 * 1024 * 1024,
          firmware: { type: 'bios', secureBoot: false },
          autostart: true,
          persistent: true,
          ownerUserId: 'alice',
        }),
      );
    });

    it('lists only the caller’s own machines for an owner, and defaults to the owner scope', async () => {
      const own = await get('/virtual-machines/machines', alice);
      const other = await get('/virtual-machines/machines', bob);

      expect(
        own.json().machines.map(({ name }: { name: string }) => name),
      ).toEqual(['a-web']);
      expect(
        other.json().machines.map(({ name }: { name: string }) => name),
      ).toEqual(['b-ci']);
      expect(own.json().hosts).toHaveLength(2);
    });

    it('needs the calling user and a known scope', async () => {
      expect((await get('/virtual-machines/machines', {})).statusCode).toBe(
        400,
      );
      expect(
        (
          await get('/virtual-machines/machines', {
            'x-rebroid-vm-user': 'u',
            'x-rebroid-vm-scope': 'root',
          })
        ).statusCode,
      ).toBe(400);
    });

    it('says a host that never connected is not available instead of listing nothing as fact', async () => {
      fake.addHost({ id: 'c', connected: false });

      const response = await get('/virtual-machines/machines');

      expect(response.json().hosts).toContainEqual(
        expect.objectContaining({
          hostId: 'c',
          state: 'connecting',
          available: false,
          refreshedAt: null,
        }),
      );
    });

    it('keeps a host that is down in the list, stale, with its last machines', async () => {
      fake.drop('a');

      const body = (await get('/virtual-machines/machines')).json();

      expect(body.hosts[0]).toMatchObject({
        hostId: 'a',
        state: 'unreachable',
        available: true,
        stale: true,
      });
      expect(body.hosts[1]).toMatchObject({ hostId: 'b', stale: false });
      expect(body.machines).toHaveLength(5);
    });

    it('gives the detail of a machine with disks, interfaces and graphics', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/machines/${web.uuid}`,
      );

      expect(response.statusCode).toBe(200);
      const { host, machine } = response.json();
      expect(host).toMatchObject({ hostId: 'a', available: true });
      expect(machine).toMatchObject({
        uuid: web.uuid,
        ownerUserId: 'alice',
        disks: [
          {
            target: 'vda',
            bus: 'virtio',
            device: 'disk',
            source: { kind: 'file', path: '/images/a-web.qcow2' },
          },
          { target: 'sda', device: 'cdrom' },
        ],
        interfaces: [
          {
            mac: '52:54:00:0a:00:01',
            model: 'virtio',
            attachment: { kind: 'network', network: 'a-nat' },
          },
        ],
        graphics: [{ type: 'vnc', listen: { kind: 'address' } }],
      });
    });

    it('reads machine XML without secrets', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/machines/${web.uuid}/xml`,
      );

      expect(response.statusCode).toBe(200);
      expect(response.json().xml).toContain(web.uuid);
      expect(response.json().xml).not.toContain('a-web-console-secret');
    });
  });

  describe('not found, scope and errors', () => {
    it('answers 404 for an unknown host, machine or malformed id', async () => {
      for (const url of [
        `/virtual-machines/hosts/nope/machines/${web.uuid}`,
        `/virtual-machines/hosts/b/machines/${web.uuid}`,
        `/virtual-machines/hosts/a/machines/00000000-0000-4000-8000-000000000000`,
        `/virtual-machines/hosts/a/machines/not-a-uuid/xml`,
        `/virtual-machines/hosts/nope/networks`,
        `/virtual-machines/hosts/nope/storage-pools`,
        `/virtual-machines/hosts/a/storage-pools/${seedB.pools[0].uuid}/volumes`,
      ]) {
        const response = await get(url);
        expect([url, response.statusCode]).toEqual([url, 404]);
        expect(response.json()).toMatchObject({ code: 'not_found' });
      }
    });

    it('answers 404 for a machine outside the caller’s scope, as if it did not exist', async () => {
      const outside = await get(
        `/virtual-machines/hosts/a/machines/${web.uuid}`,
        bob,
      );
      const unowned = await get(
        `/virtual-machines/hosts/a/machines/${db.uuid}`,
        alice,
      );
      const missing = await get(
        `/virtual-machines/hosts/a/machines/00000000-0000-4000-8000-000000000000`,
        bob,
      );

      expect(outside.statusCode).toBe(404);
      expect(unowned.statusCode).toBe(404);
      expect(outside.json()).toEqual(missing.json());
      expect(
        (await get(`/virtual-machines/hosts/a/machines/${web.uuid}/xml`, bob))
          .statusCode,
      ).toBe(404);
    });

    it('keeps networks, pools and volumes for `all`', async () => {
      for (const url of [
        '/virtual-machines/hosts/a/networks',
        '/virtual-machines/hosts/a/storage-pools',
        `/virtual-machines/hosts/a/storage-pools/${images.uuid}/volumes`,
      ]) {
        const response = await get(url, alice);
        expect([url, response.statusCode]).toEqual([url, 403]);
        expect(response.json()).toMatchObject({ code: 'scope_forbidden' });
      }
    });

    it('maps what libvirt reports to the statuses of the spec', async () => {
      const detail = `/virtual-machines/hosts/a/machines/${web.uuid}`;
      const table: [LibvirtAdapterError['kind'], number][] = [
        ['NotFound', 404],
        ['InvalidState', 409],
        ['Unsupported', 422],
        ['ConnectionLost', 503],
        ['Timeout', 503],
        ['HostUnavailable', 503],
        ['Denied', 502],
        ['Failed', 502],
      ];
      for (const [kind, status] of table) {
        fake.failNext('getMachine', new LibvirtAdapterError(kind));
        const response = await get(detail);
        expect([kind, response.statusCode]).toEqual([kind, status]);
        expect(response.json()).toMatchObject({ message: expect.any(String) });
      }
    });

    it('answers 503 for the detail of a machine on a host that is down', async () => {
      fake.drop('a');

      const response = await get(
        `/virtual-machines/hosts/a/machines/${web.uuid}`,
      );

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'host_unavailable' });
    });
  });

  describe('networks, pools and volumes', () => {
    it('lists a host’s networks and pools with freshness', async () => {
      const networks = (await get('/virtual-machines/hosts/a/networks')).json();
      const pools = (
        await get('/virtual-machines/hosts/a/storage-pools')
      ).json();

      expect(networks.host).toMatchObject({ hostId: 'a', available: true });
      expect(networks.networks).toContainEqual(
        expect.objectContaining({
          name: 'a-nat',
          forward: 'nat',
          bridge: 'virbr-a1',
          state: 'active',
          ipRanges: [
            expect.objectContaining({
              address: '192.168.151.1',
              prefix: 24,
              dhcpRanges: [{ start: '192.168.151.10', end: '192.168.151.200' }],
            }),
          ],
        }),
      );
      expect(pools.pools).toContainEqual(
        expect.objectContaining({
          name: 'a-images',
          type: 'dir',
          state: 'running',
          path: '/pools/a-images',
        }),
      );
    });

    it('lists a pool’s volumes by pool UUID', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/storage-pools/${images.uuid}/volumes`,
      );

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        host: { hostId: 'a' },
        poolUuid: images.uuid,
        volumes: expect.arrayContaining([
          expect.objectContaining({ name: 'blank.img', format: 'raw' }),
        ]),
        refreshedAt: expect.any(String),
      });
    });

    it('answers 409 for the volumes of a pool that is not running', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/storage-pools/${seedA.pools[1].uuid}/volumes`,
      );

      expect(response.statusCode).toBe(409);
    });
  });

  describe('feature guard', () => {
    it('covers every route of the read API and the stream token', () => {
      const routes = gatedControllers.flatMap(routesOf);

      expect(
        routes.map(({ method, url }) => `${method} ${url}`).sort(),
      ).toEqual(
        [
          `GET /virtual-machines/machines`,
          `GET /virtual-machines/hosts/a/machines/${web.uuid}`,
          `GET /virtual-machines/hosts/a/machines/${web.uuid}/xml`,
          `GET /virtual-machines/hosts/a/networks`,
          `GET /virtual-machines/hosts/a/storage-pools`,
          `GET /virtual-machines/hosts/a/storage-pools/${images.uuid}/volumes`,
          `POST /virtual-machines/events/token`,
        ].sort(),
      );
    });

    it('refuses every one of those routes while the feature is off', async () => {
      featureEnabled = false;

      for (const { method, url } of gatedControllers.flatMap(routesOf)) {
        const response = await server.inject({
          method: method as 'GET',
          url,
          headers: admin,
        });
        expect([method, url, response.statusCode]).toEqual([method, url, 409]);
        expect(response.json()).toMatchObject({ code: 'feature_disabled' });
      }
    });

    it('answers every one of those routes while the feature is on', async () => {
      for (const { method, url } of gatedControllers.flatMap(routesOf)) {
        const response = await server.inject({
          method: method as 'GET',
          url,
          headers: admin,
        });
        expect([method, url, response.statusCode < 300]).toEqual([
          method,
          url,
          true,
        ]);
      }
    });

    it('leaves the host routes reachable while the feature is off', async () => {
      featureEnabled = false;

      const list = await server.inject({
        method: 'GET',
        url: '/virtual-machines/hosts',
      });
      const key = await server.inject({
        method: 'GET',
        url: '/virtual-machines/hosts/a/public-key',
      });

      expect(list.statusCode).toBe(200);
      expect(list.json()).toHaveLength(2);
      expect(key.statusCode).not.toBe(409);
    });
  });
});
