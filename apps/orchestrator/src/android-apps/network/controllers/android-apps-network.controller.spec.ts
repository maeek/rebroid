import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../../feature-flags/testing/serve-controllers';
import { FeatureDisabledException } from '../../../feature-flags/feature-flags.service';
import { NetworkPolicyService } from '../../../network-policy/services/network-policy.service';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsController } from '../../controllers/android-apps.controller';
import type { AndroidApplicationResponseDto } from '../../common/dto/android-application-response.dto';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { HostGraphicsService } from '../../feature/host-graphics.service';
import { AndroidAppsLifecycleService } from '../../lifecycle/services/android-apps-lifecycle.service';
import { AndroidAppsNetworkPolicyService } from '../services/android-apps-network-policy.service';
import { AndroidAppsRuntimeNetworkService } from '../services/android-apps-runtime-network.service';
import { AndroidAppsNetworkController } from './android-apps-network.controller';
import { ZONES } from '../../../zones/contracts/zones.port';
import { openZones } from '../../../zones/testing/open-zones';
import { AndroidAppsEgressRouteService } from '../services/android-apps-egress-route.service';

describe('application network policy', () => {
  let server: NestFastifyApplication;
  let app: AndroidApplication;
  let firewallEnabled: boolean;
  const save = vi.fn();
  const reconcilePolicy = vi.fn();
  const reapplyRunningPolicy = vi.fn();
  const setEgressRoute = vi.fn();

  beforeEach(async () => {
    firewallEnabled = false;
    app = {
      id: 'app-1',
      name: 'Test app',
      networkPolicyEnabled: true,
      networkPolicyAllowCidrs: '[]',
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
    } as AndroidApplication;
    save.mockReset().mockImplementation((_id, patch) => {
      Object.assign(app, patch);
      return Promise.resolve(true);
    });
    reconcilePolicy.mockReset().mockResolvedValue(undefined);
    reapplyRunningPolicy.mockReset().mockResolvedValue(undefined);
    server = await serveControllers({
      controllers: [AndroidAppsNetworkController, AndroidAppsController],
      providers: [
        AndroidAppsNetworkPolicyService,
        AndroidAppsPolicyGate,
        {
          provide: AndroidAppsQueryService,
          useValue: new AndroidAppsQueryService(
            {
              findById: async () => ({ ...app }),
              findForList: async () => [{ ...app }],
            } as never,
            { displayLabels: async () => new Map<string, string>() },
            {
              describeGateways: async (ids: string[]) =>
                new Map(
                  ids.map((id) => [
                    id,
                    { id, name: 'Netherlands', state: 'reconnecting' },
                  ]),
                ),
            } as never,
          ),
        },
        { provide: AndroidAppsLifecycleService, useValue: {} },
        { provide: ZONES, useValue: openZones() },
        { provide: HostGraphicsService, useValue: {} },

        {
          provide: AndroidAppsRuntimeNetworkService,
          useValue: { reconcilePolicy, reapplyRunningPolicy },
        },
        {
          provide: AndroidAppsRuntimeStateReconciler,
          useValue: { reconcileById: async () => ({ ...app }) },
        },
        {
          provide: AndroidAppsStateWriter,
          useValue: { saveNetworkPolicyConfiguration: save },
        },
        { provide: NetworkPolicyService, useValue: {} },
        {
          provide: AndroidAppsEgressRouteService,
          useValue: { setEgressRoute },
        },
      ],
      features: {
        assertEnabled: (feature: string) => {
          if (feature === 'feature.firewall' && !firewallEnabled)
            throw new FeatureDisabledException('feature.firewall');
        },
      },
    });
  });

  afterEach(() => server.close());

  it('reports the same enforcement on the app and list reads after a successful retry', async () => {
    firewallEnabled = true;
    app.status = AndroidApplicationStatus.Running;
    app.lifecycleStage = AndroidApplicationLifecycleStage.Ready;
    reapplyRunningPolicy.mockImplementationOnce(
      (runtime: AndroidApplication) => {
        const result = {
          networkPolicyStatus: 'applied',
          networkPolicyMessage: 'Firewall rules applied.',
          networkPolicyAppliedAt: new Date(),
        };
        Object.assign(app, result);
        Object.assign(runtime, result);
        return Promise.resolve();
      },
    );

    const retried = await server.inject({
      method: 'POST',
      url: '/devices/app-1/network-policy/apply',
    });
    expect(retried.statusCode).toBe(201);
    expect(retried.json().networkPolicy.status).toBe('applied');

    const list = await server.inject({ method: 'GET', url: '/devices' });
    const detail = await server.inject({
      method: 'GET',
      url: '/devices/app-1',
    });
    expect(list.statusCode).toBe(200);
    expect(detail.statusCode).toBe(200);
    const [listed] = list.json<AndroidApplicationResponseDto[]>();
    expect(listed.network.policy.result?.status).toBe('applied');
    expect(detail.json<AndroidApplicationResponseDto>().network.policy).toEqual(
      listed.network.policy,
    );
  });

  it('saves a disabled policy and retained allowlist through the API', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/devices/app-1/network-policy',
      headers: { 'x-rebroid-allow-broad-egress': 'true' },
      payload: {
        networkPolicyEnabled: false,
        networkPolicyAllowCidrs: ['10.0.0.0/8'],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().networkPolicy).toMatchObject({
      enabled: false,
      allowCidrs: ['10.0.0.0/8'],
    });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: app.id }), {
      networkPolicyEnabled: false,
      networkPolicyAllowCidrs: '["10.0.0.0/8"]',
    });
    expect(reconcilePolicy).toHaveBeenCalledWith(expect.objectContaining(app), {
      generation: expect.any(Number),
    });
    expect(reapplyRunningPolicy).not.toHaveBeenCalled();
  });

  it.each([
    { networkPolicyEnabled: false },
    { networkPolicyAllowCidrs: ['1.0.0.0/17', '8.0.0.0/17'] },
  ])(
    'rejects ungranted broad egress before writing policy (%j)',
    async (payload) => {
      firewallEnabled = true;
      const response = await server.inject({
        method: 'PATCH',
        url: '/devices/app-1/network-policy',
        payload,
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        code: 'network_egress_forbidden',
      });
      expect(save).not.toHaveBeenCalled();
      expect(reconcilePolicy).not.toHaveBeenCalled();
    },
  );

  it('retains fail-closed enforcement when firewall is enabled', async () => {
    firewallEnabled = true;
    app.status = AndroidApplicationStatus.Running;
    const response = await server.inject({
      method: 'PATCH',
      url: '/devices/app-1/network-policy',
      payload: { networkPolicyEnabled: true },
    });
    expect(response.statusCode).toBe(200);
    expect(reapplyRunningPolicy).toHaveBeenCalledWith(
      expect.objectContaining(app),
      expect.any(Number),
    );
    expect(reconcilePolicy).not.toHaveBeenCalled();
  });
});
