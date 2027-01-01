import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  requestSourceHeader,
  requestSources,
} from '@rebroid/core/access/headers';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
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
    list: vi.fn(),
    listCandidates: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    testConnection: vi.fn(),
    getAttachPlan: vi.fn(),
    attach: vi.fn(),
    rebuild: vi.fn(),
  };

  beforeEach(async () => {
    featureEnabled = true;
    for (const method of Object.values(gateways)) method.mockReset();
    server = await serveControllers({
      controllers: [EgressGatewaysController],
      providers: [
        {
          provide: EGRESS_GATEWAYS,
          useValue: gateways as Partial<EgressGatewaysPort>,
        },
      ],
      features: {
        assertEnabled: () => {
          if (!featureEnabled)
            throw new FeatureDisabledException('feature.egress-gateways');
        },
      },
    });
  });

  afterEach(() => server.close());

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
      headers: { [requestSourceHeader]: requestSources.console },
      payload: { keepAttached: true },
    });
    expect(attached.statusCode).toBe(200);
    expect(attached.json()).toEqual(result);
    expect(gateways.attach).toHaveBeenCalledWith(
      'gateway-1',
      { keepAttached: true },
      { byApiToken: false },
    );

    const rebuilt = await server.inject({
      method: 'POST',
      url: '/egress-gateways/gateway-1/rebuild',
      payload: { allowRestart: true },
    });
    expect(rebuilt.statusCode).toBe(200);
    expect(gateways.rebuild).toHaveBeenCalledWith(
      'gateway-1',
      { allowRestart: true },
      { byApiToken: true },
    );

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
