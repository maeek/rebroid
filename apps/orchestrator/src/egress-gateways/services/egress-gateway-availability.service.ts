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

/** The engine's bridge networking only changes with the engine itself. */
const BRIDGE_TTL_MS = 60_000;
/** Agent health and anything unavailable are read again soon, so a fix shows quickly. */
const SHORT_TTL_MS = 5_000;

type FirewallAgentHealth = Awaited<
  ReturnType<FirewallAgentClientService['health']>
>;

/**
 * One shared read at a time, reused until it expires. A read that fails is
 * not reused.
 */
class CachedRead<T> {
  private entry?: { value: Promise<T>; expiresAt: number };

  constructor(
    private readonly load: () => Promise<T>,
    private readonly ttlFor: (value: T) => number,
  ) {}

  get() {
    if (this.entry && Date.now() < this.entry.expiresAt)
      return this.entry.value;
    const value = this.load();
    const entry = { value, expiresAt: Number.POSITIVE_INFINITY };
    this.entry = entry;
    value.then(
      (result) => {
        entry.expiresAt = Date.now() + this.ttlFor(result);
      },
      () => {
        if (this.entry === entry) this.entry = undefined;
      },
    );
    return value;
  }
}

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

  // The gateway list, pickers and create all ask; reading the engine and the
  // agent for each would cost several Docker calls per page.
  private readonly bridge = new CachedRead(
    () => this.bridgeNetworking.bridgeNetworking(),
    (result) => (result.available ? BRIDGE_TTL_MS : SHORT_TTL_MS),
  );
  private readonly health = new CachedRead<FirewallAgentHealth>(
    () => this.firewallAgent.health(),
    () => SHORT_TTL_MS,
  );

  async availability(): Promise<EgressGatewaysAvailability> {
    if (!this.features.isEnabled('feature.firewall'))
      return unavailable('Firewall enforcement is turned off.');
    if (!this.features.isEnabled('feature.egress-gateways'))
      return unavailable('Egress gateways are turned off.');
    const bridge = await this.bridge.get();
    if (!bridge.available)
      return unavailable(
        bridge.reason ?? 'The container engine has no bridge networking.',
      );
    let health: FirewallAgentHealth;
    try {
      health = await this.health.get();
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
