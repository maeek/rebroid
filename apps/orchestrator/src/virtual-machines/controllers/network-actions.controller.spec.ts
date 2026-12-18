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
import { LIBVIRT_NETWORK_LIFECYCLE } from '../../libvirt/contracts/libvirt-network-lifecycle.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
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

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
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

  it('is off while the feature is disabled', async () => {
    featureEnabled = false;

    const response = await post('a', active.uuid, 'stop');

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'feature_disabled' });
    expect(fake.calls.some(({ call }) => call === 'stopNetwork')).toBe(false);
  });
});
