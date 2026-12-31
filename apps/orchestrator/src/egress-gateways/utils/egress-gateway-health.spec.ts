import { describe, it, expect } from 'vitest';
import type { DockerEgressAdapterHealth } from '../../docker/contracts/docker-egress-adapter.port';
import {
  isEgressAdapterHealthy,
  unhealthyAdapterReason,
} from './egress-gateway-health';

const at = (seconds: number) =>
  Date.parse('2026-12-13T10:00:00Z') + seconds * 1000;

describe('egress gateway health', () => {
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
