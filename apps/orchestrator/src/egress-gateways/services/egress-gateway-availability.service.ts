import { Inject, Injectable } from '@nestjs/common';
import {
  HOST_BRIDGE_NETWORKING,
  type HostBridgeNetworkingPort,
} from '../../device-runtime/contracts/runtime-host-capabilities.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { FirewallAgentClientService } from '../../network-policy/services/firewall-agent-client.service';
import {
  ENGINE_PAGE_READS,
  type EnginePageReadsPort,
} from '../../docker/contracts/engine-page-reads.port';
import { isEngineUnavailable } from '../../common/errors/engine-unavailable';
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
    @Inject(ENGINE_PAGE_READS)
    private readonly engine: EnginePageReadsPort,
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

  /** For the gateway list, which names an engine that does not answer instead of waiting for it. */
  async availabilityForList(): Promise<EgressGatewaysAvailability> {
    try {
      return await this.assess(() =>
        this.engine.readForPage(() => this.bridge.get()),
      );
    } catch (error) {
      if (!isEngineUnavailable(error)) throw error;
      return unavailable('The container engine does not answer.');
    }
  }

  availability(): Promise<EgressGatewaysAvailability> {
    return this.assess(() => this.bridge.get());
  }

  private async assess(
    readBridge: () => ReturnType<HostBridgeNetworkingPort['bridgeNetworking']>,
  ): Promise<EgressGatewaysAvailability> {
    if (!this.features.isEnabled('feature.firewall'))
      return unavailable('Firewall enforcement is turned off.');
    if (!this.features.isEnabled('feature.egress-gateways'))
      return unavailable('Egress gateways are turned off.');
    const bridge = await readBridge();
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
    return health.egressRouting?.supported
      ? { available: true, reason: null }
      : unavailable(
          health.egressRouting?.reason ??
            'The firewall agent cannot route through egress gateways on this host.',
        );
  }
}
