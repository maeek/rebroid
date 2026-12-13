import type { HostBridgeNetworkingPort } from '../../device-runtime/contracts/runtime-host-capabilities.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  FirewallAgentClientService,
  FirewallAgentResponse,
} from '../../network-policy/services/firewall-agent-client.service';
import { EgressGatewayAvailabilityService } from './egress-gateway-availability.service';

describe('EgressGatewayAvailabilityService', () => {
  const setup = ({
    enabled = ['feature.firewall', 'feature.egress-gateways'],
    bridge = { available: true, reason: null },
    health = async () => ({ ok: true, adapter: 'iptables' }),
  }: {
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

  it('reads an agent without the egress routing field by its adapter', async () => {
    await expect(setup().availability()).resolves.toEqual({
      available: true,
      reason: null,
    });
    await expect(
      setup({
        health: async () => ({ ok: true, adapter: 'nftables' }),
      }).availability(),
    ).resolves.toMatchObject({ available: false });
  });
});
