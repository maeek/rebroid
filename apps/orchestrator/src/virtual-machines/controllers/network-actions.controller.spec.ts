import { Logger, ValidationPipe } from '@nestjs/common';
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
import { INSTANCE_ADMISSION } from '../../instance-admission/contracts/instance-admission.port';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { LIBVIRT_NETWORK_LIFECYCLE } from '../../libvirt/contracts/libvirt-network-lifecycle.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { HostChangeRunner } from '../lifecycle/host-change-runner';
import { NetworkActionsService } from '../lifecycle/network-actions.service';
import { NetworkActionsController } from './network-actions.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);
const active = seedA.networks[0];

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };

const base = (hostId: string, uuid: string) =>
  `/virtual-machines/hosts/${hostId}/networks/${uuid}`;

describe('virtual machine network routes', () => {
  let server: NestFastifyApplication;
  let fake: InMemoryLibvirt;
  let model: InventoryReadModel;
  let featureEnabled: boolean;
  let admission: InstanceAdmissionService;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
    admission = new InstanceAdmissionService();
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    model = new InventoryReadModel(
      fake.hostsPort,
      fake.inventoryPort,
      fake.eventsPort,
      { ownerOf: () => null },
    );
    model.onModuleInit();
    await new Promise((resolve) => setImmediate(resolve));
    const module = await Test.createTestingModule({
      controllers: [NetworkActionsController],
      providers: [
        NetworkActionsService,
        HostChangeRunner,
        { provide: INSTANCE_ADMISSION, useValue: admission },
        { provide: InventoryReadModel, useValue: model },
        {
          provide: LIBVIRT_NETWORK_LIFECYCLE,
          useValue: fake.networkLifecyclePort,
        },
        {
          provide: FeatureFlagsService,
          useValue: {
            assertEnabled: () => {
              if (!featureEnabled) {
                throw new FeatureDisabledException('feature.virtual-machines');
              }
            },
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
  });

  afterEach(async () => {
    await server.close();
    model.onModuleDestroy();
  });

  const post = (
    hostId: string,
    uuid: string,
    action: string,
    headers: Record<string, string> = admin,
  ) =>
    server.inject({
      method: 'POST',
      url: `${base(hostId, uuid)}/actions/${action}`,
      headers,
    });

  it('stops an active network and returns it read again', async () => {
    const response = await post('a', active.uuid, 'stop');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      host: { hostId: 'a', state: 'connected' },
      network: { uuid: active.uuid, name: active.name, state: 'inactive' },
    });
    expect(
      model
        .listNetworks({ userId: 'admin', scope: 'all' }, 'a')
        .networks.find(({ uuid }) => uuid === active.uuid)?.state,
    ).toBe('inactive');
  });

  it('starts a stopped network', async () => {
    await post('a', active.uuid, 'stop');
    const response = await post('a', active.uuid, 'start');

    expect(response.statusCode).toBe(200);
    expect(response.json().network).toMatchObject({
      uuid: active.uuid,
      state: 'active',
    });
  });

  it('answers 409 when the network is already in the requested state', async () => {
    const response = await post('a', active.uuid, 'start');

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'invalid_state' });
  });

  it('answers 404 for an unknown action and for an unknown network', async () => {
    expect((await post('a', active.uuid, 'reboot')).statusCode).toBe(404);
    expect(
      (await post('a', '00000000-0000-4000-8000-00000000dead', 'start'))
        .statusCode,
    ).toBe(404);
  });

  it('turns autostart on and off', async () => {
    const off = await server.inject({
      method: 'PUT',
      url: `${base('a', active.uuid)}/autostart`,
      headers: admin,
      payload: { enabled: !active.autostart },
    });

    expect(off.statusCode).toBe(200);
    expect(off.json().network).toMatchObject({
      uuid: active.uuid,
      autostart: !active.autostart,
    });
    expect(
      (
        await server.inject({
          method: 'PUT',
          url: `${base('a', active.uuid)}/autostart`,
          headers: admin,
          payload: { enabled: 'yes' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('returns the network XML', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `${base('a', active.uuid)}/xml`,
      headers: admin,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().xml).toContain(`<name>${active.name}</name>`);
  });

  it('refuses an account that is not an administrator before libvirt is called', async () => {
    const response = await post('a', active.uuid, 'stop', alice);

    expect(response.statusCode).toBe(403);
    expect(fake.calls.some(({ call }) => call === 'stopNetwork')).toBe(false);
    expect(
      (
        await server.inject({
          method: 'GET',
          url: `${base('a', active.uuid)}/xml`,
          headers: alice,
        })
      ).statusCode,
    ).toBe(403);
  });

  it('maps a host that cannot be reached to 503', async () => {
    fake.failNext('stopNetwork', new LibvirtAdapterError('HostUnavailable'));

    expect((await post('a', active.uuid, 'stop')).statusCode).toBe(503);
  });

  it('refuses every network change while a restore is in progress', async () => {
    await admission.close();

    const responses = [
      await post('a', active.uuid, 'stop'),
      await server.inject({
        method: 'PUT',
        url: `${base('a', active.uuid)}/autostart`,
        headers: admin,
        payload: { enabled: false },
      }),
      await server.inject({
        method: 'DELETE',
        url: base('a', active.uuid),
        headers: admin,
      }),
      await server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts/a/networks',
        headers: admin,
        payload: {
          name: 'lab',
          forward: 'nat',
          bridge: 'virbr-lab',
          ipv4: { address: '192.168.50.1', prefix: 24 },
          autostart: false,
          start: false,
        },
      }),
    ];

    for (const response of responses) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'restore_in_progress' });
    }
    const calls = fake.calls.map(({ call }) => call);
    for (const call of [
      'stopNetwork',
      'setNetworkAutostart',
      'removeNetwork',
      'defineNetwork',
    ]) {
      expect(calls).not.toContain(call);
    }
  });

  it('is off while the feature is disabled', async () => {
    featureEnabled = false;

    const response = await post('a', active.uuid, 'stop');

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'feature_disabled' });
    expect(fake.calls.some(({ call }) => call === 'stopNetwork')).toBe(false);
  });

  describe('create and delete', () => {
    const create = (
      payload: Record<string, unknown>,
      headers: Record<string, string> = admin,
    ) =>
      server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts/a/networks',
        headers,
        payload,
      });
    const body = (overrides: Record<string, unknown> = {}) => ({
      name: 'lab',
      forward: 'nat',
      bridge: 'virbr-lab',
      ipv4: {
        address: '192.168.50.1',
        prefix: 24,
        dhcp: { start: '192.168.50.100', end: '192.168.50.200' },
      },
      autostart: true,
      start: true,
      ...overrides,
    });

    it('defines, autostarts and starts a network', async () => {
      const response = await create(body());

      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        incomplete: [],
        network: {
          name: 'lab',
          state: 'active',
          autostart: true,
          forward: 'nat',
          bridge: 'virbr-lab',
        },
      });
    });

    it('leaves the network stopped when start is off', async () => {
      const response = await create(
        body({ start: false, autostart: false, forward: 'isolated' }),
      );

      expect(response.json().network).toMatchObject({
        state: 'inactive',
        autostart: false,
      });
    });

    it('reports a step that failed after the network was defined', async () => {
      fake.failNext('startNetwork', new LibvirtAdapterError('Failed'));

      const response = await create(body());

      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        incomplete: ['start'],
        network: { name: 'lab', state: 'inactive' },
      });
    });

    it('answers 409 for a name that is taken and 400 for invalid settings', async () => {
      const taken = await create(body({ name: active.name }));
      expect(taken.statusCode).toBe(409);
      expect(taken.json()).toMatchObject({
        code: 'conflict',
        fields: ['name'],
      });

      const invalid = await create(
        body({ ipv4: { address: '192.168.50.0', prefix: 24 } }),
      );
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json()).toMatchObject({
        code: 'validation',
        fields: ['ipv4.address'],
      });
      expect((await create(body({ forward: 'route' }))).statusCode).toBe(400);
    });

    it('refuses an account that is not an administrator', async () => {
      expect((await create(body(), alice)).statusCode).toBe(403);
      expect(fake.calls.some(({ call }) => call === 'defineNetwork')).toBe(
        false,
      );
    });

    it('deletes a stopped network and refuses an active one', async () => {
      const refused = await server.inject({
        method: 'DELETE',
        url: base('a', active.uuid),
        headers: admin,
      });
      expect(refused.statusCode).toBe(409);

      await post('a', active.uuid, 'stop');
      const removed = await server.inject({
        method: 'DELETE',
        url: base('a', active.uuid),
        headers: admin,
      });
      expect(removed.statusCode).toBe(204);
      expect(
        model
          .listNetworks({ userId: 'admin', scope: 'all' }, 'a')
          .networks.some(({ uuid }) => uuid === active.uuid),
      ).toBe(false);
      expect(
        (
          await server.inject({
            method: 'DELETE',
            url: base('a', active.uuid),
            headers: admin,
          })
        ).statusCode,
      ).toBe(404);
    });
  });
});
