import { describe, it, expect, beforeEach, vi } from 'vitest';
import { markEngineUnavailable } from '../../common/errors/engine-unavailable';
import type { HostBridgeNetworkingPort } from '../../device-runtime/contracts/runtime-host-capabilities.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  FirewallAgentClientService,
  FirewallAgentResponse,
} from '../../network-policy/services/firewall-agent-client.service';
import { EgressGatewayAvailabilityService } from './egress-gateway-availability.service';

const answering = { readForPage: <T>(read: () => Promise<T>) => read() };

describe('EgressGatewayAvailabilityService', () => {
  const setup = ({
    enabled = ['feature.firewall', 'feature.egress-gateways'],
    bridge = { available: true, reason: null },
    health = async () => ({
      ok: true,
      adapter: 'iptables',
      egressRouting: { supported: true, reason: null },
    }),
    engine = answering,
  }: {
    engine?: typeof answering;
    enabled?: string[];
    bridge?: { available: boolean; reason: string | null };
    health?: () => Promise<FirewallAgentResponse>;
  } = {}) =>
    new EgressGatewayAvailabilityService(
      {
        isEnabled: (key: string) => enabled.includes(key),
      } as unknown as FeatureFlagsService,
      { bridgeNetworking: async () => bridge } as HostBridgeNetworkingPort,
      { health } as unknown as FirewallAgentClientService,
      engine,
    );

  it('is available with both features, bridge networking and a supporting agent', async () => {
    await expect(
      setup({
        health: async () => ({
          ok: true,
          adapter: 'nftables',
          egressRouting: { supported: true, reason: null },
        }),
      }).availability(),
    ).resolves.toEqual({ available: true, reason: null });
  });

  it('explains each missing requirement', async () => {
    await expect(setup({ enabled: [] }).availability()).resolves.toEqual({
      available: false,
      reason: 'Firewall enforcement is turned off.',
    });
    await expect(
      setup({ enabled: ['feature.firewall'] }).availability(),
    ).resolves.toEqual({
      available: false,
      reason: 'Egress gateways are turned off.',
    });
    await expect(
      setup({
        bridge: { available: false, reason: 'The engine runs rootless.' },
      }).availability(),
    ).resolves.toEqual({
      available: false,
      reason: 'The engine runs rootless.',
    });
    await expect(
      setup({
        health: async () => {
          throw new Error('connect ENOENT /run/firewall.sock');
        },
      }).availability(),
    ).resolves.toEqual({
      available: false,
      reason: 'The firewall agent is not reachable or not ready.',
    });
    await expect(
      setup({
        health: async () => ({
          ok: true,
          adapter: 'nftables',
          egressRouting: {
            supported: false,
            reason: 'Docker isolates networks with nftables.',
          },
        }),
      }).availability(),
    ).resolves.toEqual({
      available: false,
      reason: 'Docker isolates networks with nftables.',
    });
  });

  it('names an engine that does not answer in the list, and only once the features are on', async () => {
    const silent = new Error('connect ECONNREFUSED');
    markEngineUnavailable(silent);
    const engine = { readForPage: () => Promise.reject(silent) };
    await expect(setup({ engine }).availabilityForList()).resolves.toEqual({
      available: false,
      reason: 'The container engine does not answer.',
    });
    await expect(
      setup({ engine, enabled: [] }).availabilityForList(),
    ).resolves.toEqual({
      available: false,
      reason: 'Firewall enforcement is turned off.',
    });
    // A create asks the engine itself.
    await expect(setup({ engine }).availability()).resolves.toEqual({
      available: true,
      reason: null,
    });
  });

  describe('caching', () => {
    let now = 1_000_000;
    beforeEach(() => {
      now = 1_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => now);
    });

    const counted = ({
      bridge = { available: true, reason: null as string | null },
      healthy = true,
    } = {}) => {
      const calls = { bridge: 0, health: 0 };
      const service = new EgressGatewayAvailabilityService(
        {
          isEnabled: () => true,
        } as unknown as FeatureFlagsService,
        {
          bridgeNetworking: async () => {
            calls.bridge += 1;
            return bridge;
          },
        } as HostBridgeNetworkingPort,
        {
          health: async () => {
            calls.health += 1;
            if (!healthy) throw new Error('connect ENOENT');
            return {
              ok: true,
              adapter: 'iptables',
              egressRouting: { supported: true, reason: null },
            };
          },
        } as unknown as FirewallAgentClientService,
        answering,
      );
      return { service, calls };
    };

    it('reads the engine and the agent once for repeated and concurrent calls', async () => {
      const { service, calls } = counted();

      await Promise.all([service.availability(), service.availability()]);
      now += 4_000;
      await expect(service.availability()).resolves.toEqual({
        available: true,
        reason: null,
      });

      expect(calls).toEqual({ bridge: 1, health: 1 });
    });

    it('asks the agent again after a few seconds and the engine after a minute', async () => {
      const { service, calls } = counted();
      await service.availability();

      now += 5_001;
      await service.availability();
      expect(calls).toEqual({ bridge: 1, health: 2 });

      now += 60_000;
      await service.availability();
      expect(calls).toEqual({ bridge: 2, health: 3 });
    });

    it('checks an engine without bridge networking and an unreachable agent again soon', async () => {
      const { service, calls } = counted({
        bridge: { available: false, reason: 'No bridge.' },
      });
      await service.availability();
      now += 5_001;
      await service.availability();
      expect(calls.bridge).toBe(2);

      const unreachable = counted({ healthy: false });
      await unreachable.service.availability();
      await unreachable.service.availability();
      expect(unreachable.calls.health).toBe(2);
    });
  });
});
