import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { PulseHistoryService } from '../pulses/pulse-history.service';
import { Logger, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  LibvirtAdapterError,
  LIBVIRT_INVENTORY_EVENTS,
  LIBVIRT_INVENTORY,
} from '@rebroid/libvirt-adapter/contracts';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MACHINE_OWNERSHIP } from '../inventory/machine-ownership';
import { newRecord } from '../metadata/machine-metadata.rules';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { MachineMetadataStore } from '../metadata/machine-metadata.store';
import { openMetadataDatabase } from '../testing/metadata-database';
import { HostInventoryController } from './host-inventory.controller';
import { HostsController } from './hosts.controller';
import { MachineOwnersController } from './machine-owners.controller';
import { MachinesController } from './machines.controller';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';
import { requestValidation } from '../testing/request-validation';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const db = seedA.machines[1];
const images = seedA.pools[0];

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };

const gatedControllers = [MachinesController, HostInventoryController];

/** A valid body for the routes that take one. */
const bodyOf = (url: string) => {
  if (url.endsWith('/metadata')) return { tags: ['t'], note: 'n' };
  if (url.endsWith('/owner')) return { ownerUserId: 'alice' };
  if (url.endsWith('/pulses'))
    return { machines: [{ hostId: 'a', uuid: web.uuid }] };
  return undefined;
};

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
  let metadataDb: Awaited<ReturnType<typeof openMetadataDatabase>>;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
    metadataDb = await openMetadataDatabase();
    const now = new Date();
    await metadataDb.repository.apply(
      [
        {
          ...newRecord('a', web.uuid, now),
          ownerUserId: 'alice',
          tags: ['prod'],
          note: 'front end',
        },
        { ...newRecord('b', seedB.machines[0].uuid, now), ownerUserId: 'bob' },
      ],
      [],
    );
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    const module = await Test.createTestingModule({
      controllers: [
        HostsController,
        MachineOwnersController,
        ...gatedControllers,
      ],
      providers: [
        InventoryReadModel,
        { provide: LIBVIRT_HOSTS, useValue: inMemoryHostsPort(fake) },
        { provide: LIBVIRT_INVENTORY, useValue: fake.inventoryPort },
        { provide: LIBVIRT_INVENTORY_EVENTS, useValue: fake.eventsPort },
        metadataDb.repositoryProvider,
        MachineMetadataStore,
        { provide: MACHINE_OWNERSHIP, useExisting: MachineMetadataStore },
        MachineMetadataService,
        PulseHistoryService,
        {
          provide: ConsoleSessionService,
          useValue: { openMachines: () => [] },
        },
        { provide: ConfigService, useValue: { get: () => 30 } },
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
    server.useGlobalPipes(requestValidation());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
    await module.get(MachineMetadataStore).onModuleInit();
    module.get(MachineMetadataService).onModuleInit();
    module.get(InventoryReadModel).onModuleInit();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  afterEach(async () => {
    await server.close();
    await metadataDb.db.destroy();
  });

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

    it('finds the machine of an owner by an id in capitals', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/machines/${web.uuid.toUpperCase()}`,
        alice,
      );

      expect(response.statusCode).toBe(200);
      expect(response.json().machine).toMatchObject({
        uuid: web.uuid,
        tags: ['prod'],
      });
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

    it('keeps networks, pools, volumes and machine hardware for `all`', async () => {
      for (const url of [
        '/virtual-machines/hosts/a/machine-hardware',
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
        // A read may always be sent again once the host answers.
        expect([kind, response.json().retryable]).toEqual([
          kind,
          status === 503 ? true : undefined,
        ]);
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

    it('reads the volumes of a pool named in capitals as those of the same pool', async () => {
      const reads = jest.spyOn(fake.inventoryPort, 'listVolumes');
      for (const uuid of [images.uuid, images.uuid.toUpperCase()]) {
        const response = await get(
          `/virtual-machines/hosts/a/storage-pools/${uuid}/volumes`,
        );
        expect(response.json()).toMatchObject({ poolUuid: images.uuid });
      }

      expect(reads).toHaveBeenCalledTimes(1);
    });

    it('answers 409 for the volumes of a pool that is not running', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/storage-pools/${seedA.pools[1].uuid}/volumes`,
      );

      expect(response.statusCode).toBe(409);
    });
  });

  describe('owner, tags and note', () => {
    const metadataUrl = (uuid = web.uuid, host = 'a') =>
      `/virtual-machines/hosts/${host}/machines/${uuid}/metadata`;
    const ownerUrl = (uuid = web.uuid) =>
      `/virtual-machines/hosts/a/machines/${uuid}/owner`;
    const put = (
      url: string,
      payload: unknown,
      headers: Record<string, string> = admin,
    ) =>
      server.inject({
        method: 'PUT',
        url,
        headers,
        payload: payload as object,
      });

    it('shows tags and the note in the list and the detail', async () => {
      const list = (await get('/virtual-machines/machines', alice)).json();
      const detail = (
        await get(`/virtual-machines/hosts/a/machines/${web.uuid}`, alice)
      ).json();

      expect(list.machines[0]).toMatchObject({
        ownerUserId: 'alice',
        tags: ['prod'],
        note: 'front end',
      });
      expect(detail.machine).toMatchObject({
        tags: ['prod'],
        note: 'front end',
      });
      const unowned = (await get('/virtual-machines/machines')).json().machines;
      expect(
        unowned.find(({ uuid }: { uuid: string }) => uuid === db.uuid),
      ).toMatchObject({ ownerUserId: null, tags: [], note: '' });
    });

    it('lets an owner and `all` replace tags and the note', async () => {
      const own = await put(
        metadataUrl(),
        { tags: ['a', 'b'], note: 'x' },
        alice,
      );
      const all = await put(metadataUrl(db.uuid), { tags: ['c'], note: '' });

      expect(own.statusCode).toBe(200);
      expect(own.json()).toEqual({
        hostId: 'a',
        uuid: web.uuid,
        ownerUserId: 'alice',
        tags: ['a', 'b'],
        note: 'x',
        displayName: null,
        icon: null,
        color: null,
      });
      expect(all.statusCode).toBe(200);
      expect(all.json()).toMatchObject({ ownerUserId: null, tags: ['c'] });
    });

    it('answers 404 to someone who may not see the machine', async () => {
      for (const [url, headers] of [
        [metadataUrl(), bob],
        [metadataUrl(db.uuid), alice],
        [metadataUrl('00000000-0000-4000-8000-000000000000'), admin],
        [metadataUrl(web.uuid, 'nope'), admin],
      ] as const) {
        const response = await put(url, { tags: [], note: '' }, headers);
        expect([url, response.statusCode]).toEqual([url, 404]);
      }
    });

    it('answers 503 while the machine’s host is down', async () => {
      fake.drop('a');

      const response = await put(metadataUrl(), { tags: [], note: 'n' });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'host_unavailable' });
    });

    it('refuses tags and a note outside the bounds with 400', async () => {
      for (const payload of [
        { tags: Array.from({ length: 21 }, (_, i) => `t${i}`), note: '' },
        { tags: ['x'.repeat(33)], note: '' },
        { tags: [''], note: '' },
        { tags: ['ok'], note: 'n'.repeat(2_001) },
        { tags: 'ok', note: '' },
        { tags: null },
        { note: null },
        { displayName: '' },
        { displayName: '   ' },
        { displayName: 'n'.repeat(65) },
        { displayName: 'a\nb' },
        { displayName: 3 },
        { icon: 'beos' },
        { icon: 'Linux' },
        { icon: 3 },
        { color: 'navy' },
        { tags: [], note: '', owner: 'x' },
      ]) {
        const response = await put(metadataUrl(), payload);
        expect([
          JSON.stringify(payload).slice(0, 40),
          response.statusCode,
        ]).toEqual([JSON.stringify(payload).slice(0, 40), 400]);
      }
    });

    it('sets, keeps and clears the display name, icon and color', async () => {
      const set = await put(
        metadataUrl(),
        { displayName: '  Web front  ', icon: 'debian' },
        alice,
      );
      expect(set.statusCode).toBe(200);
      expect(set.json()).toMatchObject({
        tags: ['prod'],
        note: 'front end',
        displayName: 'Web front',
        icon: 'debian',
      });

      const tagsOnly = await put(metadataUrl(), { tags: ['x'] }, alice);
      expect(tagsOnly.json()).toMatchObject({
        tags: ['x'],
        note: 'front end',
        displayName: 'Web front',
        icon: 'debian',
      });

      const iconOnly = await put(
        metadataUrl(),
        { icon: 'linux', color: 'orange' },
        alice,
      );
      expect(iconOnly.json()).toMatchObject({
        displayName: 'Web front',
        icon: 'linux',
        color: 'orange',
      });

      const list = (await get('/virtual-machines/machines', alice)).json();
      const detail = (
        await get(`/virtual-machines/hosts/a/machines/${web.uuid}`, alice)
      ).json();
      expect(list.machines[0]).toMatchObject({
        displayName: 'Web front',
        icon: 'linux',
        color: 'orange',
      });
      expect(detail.machine).toMatchObject({
        displayName: 'Web front',
        icon: 'linux',
        color: 'orange',
      });

      const cleared = await put(
        metadataUrl(),
        { displayName: null, icon: null, color: null },
        alice,
      );
      expect(cleared.json()).toMatchObject({
        tags: ['x'],
        displayName: null,
        icon: null,
        color: null,
      });
    });

    it('keeps the display name and icon through a libvirt rename', async () => {
      await put(metadataUrl(), { displayName: 'Web', icon: 'ubuntu' });

      fake.renameMachine('a', web.uuid, 'renamed-in-libvirt');
      await new Promise((resolve) => setTimeout(resolve, 600));

      const detail = (
        await get(`/virtual-machines/hosts/a/machines/${web.uuid}`, alice)
      ).json();
      expect(detail.machine).toMatchObject({
        name: 'renamed-in-libvirt',
        displayName: 'Web',
        icon: 'ubuntu',
      });
    });

    it('samples only the machines the caller may see, and caps the request', async () => {
      const pulses = (headers: Record<string, string>, machines: unknown[]) =>
        server.inject({
          method: 'POST',
          url: '/virtual-machines/pulses',
          headers,
          payload: { machines },
        });
      const ref = { hostId: 'a', uuid: web.uuid };
      expect((await pulses(bob, [ref])).json()).toEqual({
        machines: [],
        hosts: [],
      });
      const seen = (await pulses(admin, [ref])).json() as {
        machines: { uuid: string }[];
      };
      expect(seen.machines.map((machine) => machine.uuid)).toEqual([web.uuid]);
      expect(
        (
          await pulses(
            admin,
            Array.from({ length: 61 }, () => ref),
          )
        ).statusCode,
      ).toBe(400);
    });

    it('lets only `all` assign, transfer or remove an owner', async () => {
      const refused = await put(ownerUrl(), { ownerUserId: 'bob' }, alice);
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ code: 'scope_forbidden' });

      const transferred = await put(ownerUrl(), { ownerUserId: 'bob' });
      expect(transferred.json()).toMatchObject({ ownerUserId: 'bob' });
      expect(
        (await get('/virtual-machines/machines', alice)).json().machines,
      ).toEqual([]);
      expect(
        (await get(`/virtual-machines/hosts/a/machines/${web.uuid}`, bob))
          .statusCode,
      ).toBe(200);

      const removed = await put(ownerUrl(), { ownerUserId: null });
      expect(removed.json()).toMatchObject({
        ownerUserId: null,
        tags: ['prod'],
      });
      for (const payload of [{}, { ownerUserId: '' }, { ownerUserId: 5 }]) {
        expect((await put(ownerUrl(), payload)).statusCode).toBe(400);
      }
    });

    it('clears the owner of a deleted user, also while the feature is off', async () => {
      featureEnabled = false;

      const response = await server.inject({
        method: 'POST',
        url: '/virtual-machines/owners/clear',
        payload: { ownerUserIds: ['alice', 'nobody'] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ cleared: 1 });
      featureEnabled = true;
      expect(
        (await get('/virtual-machines/machines', alice)).json().machines,
      ).toEqual([]);
      const refused = await server.inject({
        method: 'POST',
        url: '/virtual-machines/owners/clear',
        payload: { ownerUserIds: [] },
      });
      expect(refused.statusCode).toBe(400);
    });
  });

  describe('feature guard', () => {
    it('covers every route of the read API', () => {
      const routes = gatedControllers.flatMap(routesOf);

      expect(
        routes.map(({ method, url }) => `${method} ${url}`).sort(),
      ).toEqual(
        [
          `GET /virtual-machines/machines`,
          `POST /virtual-machines/pulses`,
          `GET /virtual-machines/hosts/a/machines/${web.uuid}`,
          `GET /virtual-machines/hosts/a/machines/${web.uuid}/stats`,
          `GET /virtual-machines/hosts/a/machines/${web.uuid}/xml`,
          `GET /virtual-machines/hosts/a/machine-hardware`,
          `GET /virtual-machines/hosts/a/networks`,
          `GET /virtual-machines/hosts/a/storage-pools`,
          `GET /virtual-machines/hosts/a/storage-pools/${images.uuid}/volumes`,
          `PUT /virtual-machines/hosts/a/machines/${web.uuid}/metadata`,
          `PUT /virtual-machines/hosts/a/machines/${web.uuid}/owner`,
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
          payload: bodyOf(url),
        });
        expect([method, url, response.statusCode < 300]).toEqual([
          method,
          url,
          true,
        ]);
      }
    });

    it('refuses the host routes while the feature is off', async () => {
      featureEnabled = false;

      const list = await server.inject({
        method: 'GET',
        url: '/virtual-machines/hosts',
      });
      const removal = await server.inject({
        method: 'DELETE',
        url: '/virtual-machines/hosts/a',
      });

      expect(list.statusCode).toBe(409);
      expect(list.json()).toMatchObject({ code: 'feature_disabled' });
      expect(removal.statusCode).toBe(409);
    });
  });
});
