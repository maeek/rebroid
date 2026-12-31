import { describe, it, expect } from 'vitest';
import type { DockerEgressAdapterHealth } from '../../docker/contracts/docker-egress-adapter.port';
import {
  initialEgressGatewayHealth,
  isEgressAdapterHealthy,
  observeEgressGateway,
  unhealthyAdapterReason,
  type EgressGatewayHealth,
} from './egress-gateway-health';

const at = (seconds: number) =>
  Date.parse('2026-12-13T10:00:00Z') + seconds * 1000;

const observe = (
  health: EgressGatewayHealth,
  steps: Array<[number, Parameters<typeof observeEgressGateway>[1]]>,
) =>
  steps.reduce(
    (current, [seconds, observation]) =>
      observeEgressGateway(current, observation, at(seconds)),
    health,
  );

describe('egress gateway health', () => {
  it('is connected while the adapter is healthy', () => {
    const health = observe(initialEgressGatewayHealth(), [
      [0, { kind: 'adapter-started' }],
      [5, { kind: 'adapter', healthy: true }],
    ]);
    expect(health.state).toBe('connected');
  });

  it('reconnects for 30 seconds after losing health, then reports the tunnel down', () => {
    const connected = observe(initialEgressGatewayHealth(), [
      [0, { kind: 'adapter', healthy: true }],
    ]);
    expect(
      observe(connected, [
        [10, { kind: 'adapter', healthy: false }],
        [39, { kind: 'adapter', healthy: false }],
      ]).state,
    ).toBe('reconnecting');
    expect(
      observe(connected, [
        [10, { kind: 'adapter', healthy: false }],
        [40, { kind: 'adapter', healthy: false }],
      ]).state,
    ).toBe('tunnel-down');
  });

  it('reports a starting adapter as reconnecting until it has been unhealthy for 30 seconds', () => {
    const started = observe(initialEgressGatewayHealth(), [
      [0, { kind: 'adapter-started' }],
      [20, { kind: 'adapter', healthy: false }],
    ]);
    expect(started.state).toBe('reconnecting');
    expect(
      observe(started, [[30, { kind: 'adapter', healthy: false }]]).state,
    ).toBe('tunnel-down');
  });

  it('recovers to connected and restarts the grace period on the next failure', () => {
    const health = observe(initialEgressGatewayHealth(), [
      [0, { kind: 'adapter', healthy: false }],
      [40, { kind: 'adapter', healthy: false }],
      [45, { kind: 'adapter', healthy: true }],
      [50, { kind: 'adapter', healthy: false }],
    ]);
    expect(health.state).toBe('reconnecting');
  });

  it('reports a stopped container, a failure and a needed setup with their reasons', () => {
    expect(
      observe(initialEgressGatewayHealth(), [
        [0, { kind: 'adapter', healthy: true }],
        [1, { kind: 'container-stopped', reason: 'Start gluetun.' }],
      ]),
    ).toMatchObject({ state: 'container-stopped', reason: 'Start gluetun.' });
    expect(
      observe(initialEgressGatewayHealth(), [
        [0, { kind: 'failed', reason: 'Could not pull the image.' }],
      ]),
    ).toMatchObject({ state: 'failed', reason: 'Could not pull the image.' });
    expect(
      observe(initialEgressGatewayHealth(), [
        [
          0,
          {
            kind: 'setup-required',
            problem: 'route-conflict',
            reason: 'Declare the network.',
          },
        ],
        [1, { kind: 'progress', reason: 'Attaching.' }],
      ]),
    ).toMatchObject({
      state: 'setup-required',
      problem: 'route-conflict',
      reason: 'Declare the network.',
    });
  });

  it('shows progress only while reconnecting and clears the reason when connected', () => {
    const starting = observe(initialEgressGatewayHealth(), [
      [0, { kind: 'progress', reason: 'Creating network.' }],
    ]);
    expect(starting).toMatchObject({
      state: 'reconnecting',
      reason: 'Creating network.',
    });
    expect(
      observe(starting, [[1, { kind: 'adapter', healthy: true }]]),
    ).toMatchObject({ state: 'connected', reason: null, problem: null });
  });

  it("names the adapter's own reason once the tunnel is down", () => {
    const down = observe(initialEgressGatewayHealth(), [
      [0, { kind: 'adapter', healthy: false, reason: 'No default route.' }],
      [30, { kind: 'adapter', healthy: false, reason: 'No default route.' }],
    ]);
    expect(down.state).toBe('tunnel-down');
    expect(down.reason).toMatch(/^No default route\. Check the VPN container/);
  });

  describe('adapter verdict', () => {
    const healthy: DockerEgressAdapterHealth = {
      containerId: 'adapter',
      state: 'running',
      health: 'healthy',
      status: {
        rules: true,
        route: 'tunnel',
        replyRoute: true,
        forwarding: true,
        checkedAt: new Date(at(0)).toISOString(),
      },
      vpnContainerId: 'vpn',
      exit: null,
    };

    it('needs running rules, forwarding, a tunnel route and a reply route', () => {
      expect(isEgressAdapterHealthy(healthy, at(5))).toBe(true);
      expect(isEgressAdapterHealthy({ ...healthy, health: null }, at(5))).toBe(
        true,
      );
      for (const status of [
        { ...healthy.status!, rules: false },
        { ...healthy.status!, forwarding: false },
        { ...healthy.status!, replyRoute: false },
        { ...healthy.status!, route: 'docker' as const },
        { ...healthy.status!, route: 'none' as const },
        null,
      ]) {
        expect(isEgressAdapterHealthy({ ...healthy, status }, at(5))).toBe(
          false,
        );
      }
      expect(
        isEgressAdapterHealthy({ ...healthy, health: 'unhealthy' }, at(5)),
      ).toBe(false);
      expect(
        isEgressAdapterHealthy({ ...healthy, state: 'stopped' }, at(5)),
      ).toBe(false);
    });

    it('distrusts a status the adapter stopped updating', () => {
      expect(isEgressAdapterHealthy(healthy, at(61))).toBe(false);
      expect(unhealthyAdapterReason(healthy, at(61))).toBe(
        'The egress adapter stopped checking its rules.',
      );
    });

    it('says why an unhealthy adapter is unhealthy', () => {
      expect(
        unhealthyAdapterReason(
          { ...healthy, status: { ...healthy.status!, route: 'none' } },
          at(5),
        ),
      ).toMatch(/no default route/);
      expect(
        unhealthyAdapterReason(
          { ...healthy, status: { ...healthy.status!, forwarding: false } },
          at(5),
        ),
      ).toMatch(/IP forwarding is off/);
      expect(unhealthyAdapterReason(healthy, at(5))).toBeUndefined();
    });
  });
});
