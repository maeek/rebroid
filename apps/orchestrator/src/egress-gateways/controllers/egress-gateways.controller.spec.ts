import { ConflictException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
  type EgressGatewayView,
} from '../contracts/egress-gateways.port';
import { EgressGatewaysController } from './egress-gateways.controller';

const gateway: EgressGatewayView = {
  id: 'gateway-1',
  name: 'Sweden VPN',
  sourceType: 'container',
  containerName: 'gluetun',
  containerId: 'abc',
  composeService: null,
  composeNetworks: [],
  keepAttached: false,
  state: 'connected',
  stateReason: null,
  problem: null,
  egressNetworkName: 'rebroid-egress-abc',
  gatewayIp: '172.30.0.2',
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z',
};

describe('EgressGatewaysController', () => {
  let server: NestFastifyApplication;
  let featureEnabled: boolean;
  const gateways = {
    list: jest.fn(),
    listCandidates: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    testConnection: jest.fn(),
    getAttachPlan: jest.fn(),
    attach: jest.fn(),
    rebuild: jest.fn(),
  };

  beforeEach(async () => {
    featureEnabled = true;
    for (const method of Object.values(gateways)) method.mockReset();
    const module = await Test.createTestingModule({
      controllers: [EgressGatewaysController],
      providers: [
        {
          provide: EGRESS_GATEWAYS,
          useValue: gateways as Partial<EgressGatewaysPort>,
        },
        {
          provide: FeatureFlagsService,
          useValue: {
            assertEnabled: () => {
              if (!featureEnabled)
                throw new FeatureDisabledException('feature.egress-gateways');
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
    server.useGlobalPipes(new HttpValidationPipe());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => server.close());

  it('creates a gateway from a trimmed name and a container name', async () => {
    gateways.create.mockResolvedValue(gateway);

    const response = await server.inject({
      method: 'POST',
      url: '/egress-gateways',
      payload: { name: ' Sweden VPN ', containerName: 'gluetun' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(gateway);
    expect(gateways.create).toHaveBeenCalledWith({
      name: 'Sweden VPN',
      containerName: 'gluetun',
    });
  });

  it.each([
    [{ name: '  ', containerName: 'gluetun' }, ['name']],
    [{ name: 'x'.repeat(65), containerName: 'gluetun' }, ['name']],
    [{ name: 'VPN', containerName: '/gluetun' }, ['containerName']],
    [{ name: 'VPN', containerName: 'gluetun', extra: true }, ['extra']],
    [undefined, ['name', 'containerName']],
  ])('refuses to create a gateway from %j', async (payload, fields) => {
    const response = await server.inject({
      method: 'POST',
      url: '/egress-gateways',
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ fields });
    expect(gateways.create).not.toHaveBeenCalled();
  });

  it.each([
    ['PATCH', '', 'keepAttached'],
    ['POST', '/attach', 'keepAttached'],
    ['POST', '/attach', 'restart'],
    ['POST', '/rebuild', 'allowRestart'],
  ] as const)('%s %s refuses null for %s', async (method, path, field) => {
    const response = await server.inject({
      method,
      url: `/egress-gateways/gateway-1${path}`,
      payload: { [field]: null },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ fields: [field] });
    for (const change of [gateways.update, gateways.attach, gateways.rebuild])
      expect(change).not.toHaveBeenCalled();
  });

  it('keeps the refusal that names the devices using a gateway', async () => {
    const refusal = {
      statusCode: 409,
      code: 'egress_gateway_in_use',
      message: 'Set these devices to Direct or another gateway first: Signal.',
      details: { devices: [{ id: 'app-1', name: 'Signal' }] },
    };
    gateways.delete.mockRejectedValue(new ConflictException(refusal));

    const response = await server.inject({
      method: 'DELETE',
      url: '/egress-gateways/gateway-1',
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual(refusal);
  });

  it('refuses new gateways, candidates and tests while the feature is off, but still lists and deletes', async () => {
    featureEnabled = false;
    gateways.list.mockResolvedValue({
      availability: {
        available: false,
        reason: 'Egress gateways are turned off.',
      },
      gateways: [gateway],
    });

    for (const [method, url] of [
      ['POST', '/egress-gateways'],
      ['GET', '/egress-gateways/candidates'],
      ['POST', '/egress-gateways/gateway-1/test'],
    ] as const) {
      const response = await server.inject({
        method,
        url,
        payload:
          method === 'POST'
            ? { name: 'VPN', containerName: 'gluetun' }
            : undefined,
      });
      expect(response.statusCode).toBe(409);
    }
    expect(
      (await server.inject({ method: 'GET', url: '/egress-gateways' }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await server.inject({
          method: 'DELETE',
          url: '/egress-gateways/gateway-1',
        })
      ).statusCode,
    ).toBe(204);
  });

  it('renames or moves, lists candidates and tests a gateway', async () => {
    gateways.update.mockResolvedValue({ ...gateway, name: 'Stockholm' });
    gateways.listCandidates.mockResolvedValue([
      { id: 'c', name: 'wireguard', image: 'wg', state: 'running' },
    ]);
    gateways.testConnection.mockResolvedValue({
      exitIp: '185.65.134.1',
      country: 'SE',
      testedAt: '2026-12-13T10:00:00.000Z',
    });

    const renamed = await server.inject({
      method: 'PATCH',
      url: '/egress-gateways/gateway-1',
      payload: { name: 'Stockholm' },
    });
    expect(renamed.json()).toMatchObject({ name: 'Stockholm' });
    expect(gateways.update).toHaveBeenCalledWith('gateway-1', {
      name: 'Stockholm',
      containerName: undefined,
    });

    const moved = await server.inject({
      method: 'PATCH',
      url: '/egress-gateways/gateway-1',
      payload: { containerName: 'wireguard' },
    });
    expect(moved.statusCode).toBe(200);
    expect(gateways.update).toHaveBeenLastCalledWith('gateway-1', {
      name: undefined,
      containerName: 'wireguard',
    });

    const invalid = await server.inject({
      method: 'PATCH',
      url: '/egress-gateways/gateway-1',
      payload: { containerName: '../etc' },
    });
    expect(invalid.statusCode).toBe(400);

    const candidates = await server.inject({
      method: 'GET',
      url: '/egress-gateways/candidates',
    });
    expect(candidates.json()).toEqual({
      containers: [
        { id: 'c', name: 'wireguard', image: 'wg', state: 'running' },
      ],
    });

    const tested = await server.inject({
      method: 'POST',
      url: '/egress-gateways/gateway-1/test',
    });
    expect(tested.statusCode).toBe(200);
    expect(tested.json()).toEqual({
      exitIp: '185.65.134.1',
      country: 'SE',
      testedAt: '2026-12-13T10:00:00.000Z',
    });
  });

  it('plans, attaches and rebuilds a gateway, and refuses them while the feature is off', async () => {
    const plan = {
      containerName: 'surfshark',
      containerFound: true,
      containerRunning: true,
      attached: false,
      routeConflict: true,
      dependents: [
        { id: 'tx', name: 'transmission', running: true },
        { id: 'so', name: 'sonarr', running: true },
      ],
      egressNetworkName: 'rebroid-egress-abc',
      networkProblem: null,
    };
    const result = {
      gateway: { ...gateway, keepAttached: true },
      method: 'restart',
      restarted: ['transmission', 'sonarr'],
      notRestarted: [],
    };
    gateways.getAttachPlan.mockResolvedValue(plan);
    gateways.attach.mockResolvedValue(result);
    gateways.rebuild.mockResolvedValue(result);

    const planned = await server.inject({
      method: 'GET',
      url: '/egress-gateways/gateway-1/attach-plan',
    });
    expect(planned.statusCode).toBe(200);
    expect(planned.json()).toEqual(plan);

    const attached = await server.inject({
      method: 'POST',
      url: '/egress-gateways/gateway-1/attach',
      payload: { keepAttached: true },
    });
    expect(attached.statusCode).toBe(200);
    expect(attached.json()).toEqual(result);
    expect(gateways.attach).toHaveBeenCalledWith('gateway-1', {
      keepAttached: true,
    });

    const rebuilt = await server.inject({
      method: 'POST',
      url: '/egress-gateways/gateway-1/rebuild',
      payload: { allowRestart: true },
    });
    expect(rebuilt.statusCode).toBe(200);
    expect(gateways.rebuild).toHaveBeenCalledWith('gateway-1', {
      allowRestart: true,
    });

    const invalid = await server.inject({
      method: 'POST',
      url: '/egress-gateways/gateway-1/attach',
      payload: { keepAttached: 'yes' },
    });
    expect(invalid.statusCode).toBe(400);

    featureEnabled = false;
    for (const [method, url] of [
      ['GET', '/egress-gateways/gateway-1/attach-plan'],
      ['POST', '/egress-gateways/gateway-1/attach'],
      ['POST', '/egress-gateways/gateway-1/rebuild'],
    ] as const) {
      const response = await server.inject({
        method,
        url,
        payload: method === 'POST' ? {} : undefined,
      });
      expect(response.statusCode).toBe(409);
    }
    expect(gateways.attach).toHaveBeenCalledTimes(1);
  });
});
