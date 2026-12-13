import { Inject, Injectable } from '@nestjs/common';
import {
  HOST_BRIDGE_NETWORKING,
  type HostBridgeNetworkingPort,
} from '../../device-runtime/contracts/runtime-host-capabilities.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { FirewallAgentClientService } from '../../network-policy/services/firewall-agent-client.service';
import type { EgressGatewaysAvailability } from '../contracts/egress-gateways.port';

const unavailable = (reason: string): EgressGatewaysAvailability => ({
  available: false,
  reason,
});

/**
 * Whether gateways can route on this host: both features on, bridge
 * networking on the engine, and a firewall agent that supports egress routing.
 */
@Injectable()
export class EgressGatewayAvailabilityService {
  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(HOST_BRIDGE_NETWORKING)
    private readonly bridgeNetworking: HostBridgeNetworkingPort,
    private readonly firewallAgent: FirewallAgentClientService,
  ) {}

  async availability(): Promise<EgressGatewaysAvailability> {
    if (!this.features.isEnabled('feature.firewall'))
      return unavailable('Firewall enforcement is turned off.');
    if (!this.features.isEnabled('feature.egress-gateways'))
      return unavailable('Egress gateways are turned off.');
    const bridge = await this.bridgeNetworking.bridgeNetworking();
    if (!bridge.available)
      return unavailable(
        bridge.reason ?? 'The container engine has no bridge networking.',
      );
    let health: Awaited<ReturnType<FirewallAgentClientService['health']>>;
    try {
      health = await this.firewallAgent.health();
    } catch {
      return unavailable('The firewall agent is not reachable or not ready.');
    }
    if (health.ok === false)
      return unavailable('The firewall agent is not ready.');
    if (health.egressRouting) {
      return health.egressRouting.supported
        ? { available: true, reason: null }
        : unavailable(
            health.egressRouting.reason ??
              'The firewall agent cannot route through egress gateways on this host.',
          );
    }
    // Agents without the field predate the nftables check; only iptables is known to route.
    return health.adapter === 'nftables'
      ? unavailable(
          'The firewall agent cannot route through egress gateways on this host.',
        )
      : { available: true, reason: null };
  }
}
