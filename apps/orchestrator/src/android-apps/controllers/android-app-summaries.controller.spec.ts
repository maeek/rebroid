import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { AndroidApplication } from '../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../contracts/android-application-status';
import { AndroidAppsLifecycleService } from '../lifecycle/services/android-apps-lifecycle.service';
import type { AndroidApplicationsRepository } from '../persistence/android-applications.repository';
import { AndroidAppsQueryService } from '../common/services/android-apps-query.service';
import { AndroidAppsRuntimeStateReconciler } from '../common/services/android-apps-runtime-state-reconciler.service';
import { HostGraphicsService } from '../feature/host-graphics.service';
import { AndroidAppsController } from './android-apps.controller';
import type { EgressGatewaysPort } from '../../egress-gateways/contracts/egress-gateways.port';

describe('application summary query', () => {
  const listNavigation = vi.fn().mockResolvedValue([]);
  const listSummaries = vi.fn().mockResolvedValue([]);
  const getStored = vi.fn<(...args: [string]) => Promise<AndroidApplication>>();
  const findViewerRuntime =
    vi.fn<(...args: [string]) => Promise<AndroidApplication>>();
  const create = vi.fn<(...args: [unknown]) => Promise<AndroidApplication>>();
  const remove = vi.fn(async (id: string) => ({
    id,
    deleted: false,
    cleanupQueued: true,
    removedData: true,
  }));
  const gatewayState = { current: 'connected' };
  const describeGateways = vi.fn(
    async (ids: string[]) =>
      new Map(
        ids
          .filter((id) => id === 'gateway-nl')
          .map((id) => [
            id,
            { id, name: 'Netherlands', state: gatewayState.current },
          ]),
      ),
  );
  let server: NestFastifyApplication;

  beforeAll(async () => {
    server = await serveControllers({
      controllers: [AndroidAppsController],
      providers: [
        { provide: AndroidAppsLifecycleService, useValue: { create, remove } },
        {
          provide: AndroidAppsQueryService,
          useValue: Object.assign(
            new AndroidAppsQueryService(
              {
                findById: getStored,
                findViewerRuntime,
              } as unknown as AndroidApplicationsRepository,
              { displayLabels: async () => new Map<string, string>() },
              { describeGateways } as unknown as EgressGatewaysPort,
            ),
            { listSummaries, listNavigation },
          ),
        },
        { provide: AndroidAppsRuntimeStateReconciler, useValue: {} },
        {
          provide: HostGraphicsService,
          useValue: { read: async () => ({ devices: [] }) },
        },
      ],
    });
  });

  afterAll(() => server.close());

  it('lists the GPUs of the server, and does not take the address for a device', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/devices/host-graphics',
    });
    expect(response.json()).toEqual({ devices: [] });
  });

  it('requires the managed kind before dispatching provisioning', async () => {
    for (const kind of [undefined, 'external', null]) {
      const result = await server.inject({
        method: 'POST',
        url: '/devices',
        payload: { name: 'Test device', kind },
      });
      expect(result.statusCode).toBe(400);
    }
    expect(create).not.toHaveBeenCalled();
    create.mockResolvedValue(
      Object.assign(new AndroidApplication(), {
        id: 'device-id',
        status: AndroidApplicationStatus.Provisioning,
        savedProfilesJson: '[]',
      }),
    );
    const accepted = await server.inject({
      method: 'POST',
      url: '/devices',
      payload: { name: 'Test device', kind: 'managed' },
    });
    expect(accepted.statusCode).toBe(201);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Test device', kind: 'managed' }),
      undefined,
      'none',
    );
  });

  it.each([
    ['', true],
    ['?removeData=true', true],
    ['?removeData=false', false],
    ['?removeData=yes', false],
  ])(
    'reads the data choice of a removal from %j',
    async (query, removeData) => {
      const response = await server.inject({
        method: 'DELETE',
        url: `/devices/device-id${query}`,
      });
      expect(response.statusCode).toBe(200);
      expect(remove).toHaveBeenLastCalledWith('device-id', { removeData });
    },
  );

  it('projects a running viewer target from its stored record', async () => {
    const device: AndroidApplication = Object.assign(new AndroidApplication(), {
      id: 'device-id',
      ownerUserId: 'owner',
      status: AndroidApplicationStatus.Running,
      containerId: 'container-id',
    });
    findViewerRuntime.mockResolvedValue(device);
    const url = '/devices/device-id/viewer-runtime';
    const running = await server.inject({ url });
    expect(running.json()).toEqual({
      deviceId: 'device-id',
      kind: 'managed',
      ownerUserId: 'owner',
      runtimeId: 'container-id',
    });
    device.status = AndroidApplicationStatus.Stopped;
    const stopped = await server.inject({ url });
    expect(stopped.json()).toMatchObject({ runtimeId: null });
  });

  it.each([
    ['applicationIds=one', ['one']],
    ['applicationIds=one&applicationIds=two', ['one', 'two']],
  ])('accepts bounded application IDs via %s', async (query, ids) => {
    const result = await server.inject({
      method: 'GET',
      url: `/devices/summaries?ownerUserId=owner&includeRunning=true&${query}`,
    });

    expect(result.statusCode).toBe(200);
    expect(listSummaries).toHaveBeenLastCalledWith({
      ownerUserId: 'owner',
      includeRunning: 'true',
      applicationIds: ids,
    });
  });

  it('rejects an oversized ID list before reading stored state', async () => {
    listSummaries.mockClear();
    const result = await server.inject({
      method: 'GET',
      url: '/devices/summaries?applicationIds=1&applicationIds=2&applicationIds=3&applicationIds=4&applicationIds=5&applicationIds=6',
    });

    expect(result.statusCode).toBe(400);
    expect(listSummaries).not.toHaveBeenCalled();
  });

  it('validates the navigation projection request and returns a normal read response', async () => {
    const request = {
      applicationIds: [],
      includeRunning: true,
      runningLimit: 5,
      locale: 'en-US',
    };
    const response = await server.inject({
      method: 'POST',
      url: '/devices/navigation',
      payload: request,
    });
    expect(response.statusCode).toBe(200);
    expect(listNavigation).toHaveBeenCalledWith(request);

    listNavigation.mockClear();
    const invalid = await server.inject({
      method: 'POST',
      url: '/devices/navigation',
      payload: { ...request, runningLimit: 6 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(listNavigation).not.toHaveBeenCalled();
  });

  it('returns only lifecycle state until the application configuration changes', async () => {
    const app: AndroidApplication = Object.assign(new AndroidApplication(), {
      id: 'app-id',
      name: 'Original name',
      ownerUserId: 'owner',
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
      savedProfilesJson: '[]',
      networkPolicyAllowCidrs: '[]',
      updatedAt: new Date('2026-11-01T00:00:00Z'),
    });
    getStored.mockResolvedValue(app);
    const initial = await server.inject({
      method: 'GET',
      url: '/devices/app-id',
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toMatchObject({
      id: 'app-id',
      kind: 'managed',
      operations: expect.arrayContaining(['start', 'profiles', 'viewer']),
    });
    const { detailRevision } = initial.json<{ detailRevision: string }>();
    expect(detailRevision).toMatch(/^[a-f0-9]{64}$/);
    const url = `/devices/app-id/detail?revision=${detailRevision}`;
    app.status = AndroidApplicationStatus.Running;
    app.lifecycleStage = AndroidApplicationLifecycleStage.Ready;
    app.updatedAt = new Date('2026-11-02T00:00:00Z');
    app.lastScrcpyActivityAt = app.updatedAt;
    const delta = await server.inject({ method: 'GET', url });
    expect(delta.statusCode).toBe(200);
    expect(delta.json()).toMatchObject({
      ownerUserId: 'owner',
      state: {
        status: {
          currentStatus: AndroidApplicationStatus.Running,
          lastScrcpyActivityAt: app.updatedAt.toISOString(),
        },
      },
      app: null,
    });
    app.name = 'Updated name';
    const changed = await server.inject({ method: 'GET', url });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      state: null,
      app: {
        name: 'Updated name',
        detailRevision: expect.not.stringMatching(detailRevision) as unknown,
      },
    });
  });

  it('shows the egress route with its gateway state and refreshes when the state changes', async () => {
    const app = Object.assign(new AndroidApplication(), {
      id: 'routed-id',
      name: 'Routed',
      ownerUserId: 'owner',
      status: AndroidApplicationStatus.Running,
      lifecycleStage: AndroidApplicationLifecycleStage.Ready,
      savedProfilesJson: '[]',
      networkPolicyAllowCidrs: '[]',
      egressGatewayId: 'gateway-nl',
      updatedAt: new Date('2026-11-01T00:00:00Z'),
    });
    getStored.mockResolvedValue(app);
    gatewayState.current = 'connected';

    const initial = await server.inject({ url: '/devices/routed-id' });
    expect(initial.json()).toMatchObject({
      egressRoute: {
        gatewayId: 'gateway-nl',
        gatewayName: 'Netherlands',
        state: 'connected',
      },
    });

    gatewayState.current = 'tunnel-down';
    const { detailRevision } = initial.json<{ detailRevision: string }>();
    const refreshed = await server.inject({
      url: `/devices/routed-id/detail?revision=${detailRevision}`,
    });
    expect(refreshed.json()).toMatchObject({
      app: { egressRoute: { state: 'tunnel-down' } },
    });
  });

  it('shows a Direct device without an egress route', async () => {
    getStored.mockResolvedValue(
      Object.assign(new AndroidApplication(), {
        id: 'direct-id',
        name: 'Direct',
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
        updatedAt: new Date('2026-11-01T00:00:00Z'),
        savedProfilesJson: '[]',
        networkPolicyAllowCidrs: '[]',
        egressGatewayId: null,
      }),
    );

    const detail = await server.inject({ url: '/devices/direct-id' });

    expect(detail.json()).toMatchObject({ egressRoute: null });
  });
});
