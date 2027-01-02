import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FirewallAgentStaleError } from '@rebroid/core/firewall/agent-client';
import type {
  FirewallAgentPolicy,
  FirewallPolicyEgress,
} from '@rebroid/core/firewall/policy';
import {
  normalizeIpv4Cidr,
  parseAllowCidrs,
} from '@rebroid/core/firewall/policy';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTarget,
  type NetworkPolicyTargetsPort,
  type RestrictedRuntimePolicyTarget,
} from '../contracts/network-policy-targets.port';
import { getErrorMessage } from '../../common/error-message';
import {
  DOCKER_NETWORK_RUNTIME,
  type DockerNetworkRuntimePort,
} from '../../docker/contracts/docker-network-runtime.port';
import { androidKind } from '../../docker/contracts/resource-labels';
import {
  DOCKER_SIDECAR_NETWORK,
  type DockerSidecarNetworkPort,
} from '../../docker/contracts/docker-sidecar-network.port';
import {
  DOCKER_EGRESS_NETWORKS,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import {
  EGRESS_GATEWAYS,
  egressGatewayStateLabels,
  type EgressGatewaysPort,
} from '../../egress-gateways/contracts/egress-gateways.port';
import {
  AllowedDestinations,
  AppliedNetworkPolicy,
  ResolvedDefaultDestinations,
  StartupGuard,
} from '../types/network-policy.types';
import {
  extractHostname,
  readPolicyTargets,
  uniqueStrings,
} from '../utils/network-policy.utils';
import { requiresFirewallPolicy } from '../contracts/firewall-policy-requirement';
import { FirewallAgentClientService } from './firewall-agent-client.service';
import { mapWithConcurrency } from '../../common/map-with-concurrency';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { NetworkPolicyRuntimeService } from './network-policy-runtime.service';

type RuntimePolicyObservation =
  | { state: 'inactive' }
  | { state: 'uncertain'; app: RestrictedRuntimePolicyTarget }
  | {
      state: 'live';
      app: RestrictedRuntimePolicyTarget;
      policy: FirewallAgentPolicy | null;
    };

const POLICY_CONCURRENCY = 4;

const ownerOf = ({ machineKind = androidKind, id }: NetworkPolicyTarget) => ({
  kind: machineKind,
  id,
});

/** Keeps a runtime that may not reach Rebroid from opening connections to the host. */
const hostAccess = (app: NetworkPolicyTarget) =>
  app.reachesRebroid === false ? { blockHost: true as const } : {};

/**
 * How a device reaches the internet. `blocked` is a routed device whose route
 * cannot be installed: it gets no internet rather than going out directly.
 */
type EgressRoute =
  | { kind: 'direct' }
  | { kind: 'routed'; egress: FirewallPolicyEgress; warning: string | null }
  | { kind: 'blocked'; warning: string };

const staleApplicationPolicyMessage =
  'A newer network policy is already enforced for this app. Refresh to see its current state.';

/**
 * The firewall agent already committed a newer complete reconciliation
 * snapshot. Its rules stay in place; retry once with a fresh inventory.
 */
export class FirewallReconciliationSupersededError extends ServiceUnavailableException {
  constructor() {
    super(
      'A newer firewall reconciliation already ran. Existing rules were retained; reconcile again.',
    );
  }
}

type RuntimeReconciliation = {
  complete: boolean;
  /** The agent holds a newer snapshot, so this one changed nothing. */
  superseded?: true;
  unverified: RestrictedRuntimePolicyTarget[];
};

@Injectable()
export class NetworkPolicyService {
  private readonly logger = new Logger(NetworkPolicyService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly runtimes: NetworkPolicyRuntimeService,
    @Inject(DOCKER_NETWORK_RUNTIME)
    private readonly networks: DockerNetworkRuntimePort,
    @Inject(DOCKER_SIDECAR_NETWORK)
    private readonly sidecar: DockerSidecarNetworkPort,
    private readonly agent: FirewallAgentClientService,
    private readonly features: FeatureFlagsService,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: EgressGatewaysPort,
    @Inject(DOCKER_EGRESS_NETWORKS)
    private readonly egressNetworks: DockerEgressNetworksPort,
    @Inject(NETWORK_POLICY_TARGETS)
    private readonly sources: NetworkPolicyTargetsPort[],
  ) {}

  async apply(
    app: NetworkPolicyTarget,
    generation = Date.now(),
  ): Promise<AppliedNetworkPolicy> {
    if (!this.features.isEnabled('feature.firewall')) {
      if (app.egressGatewayId) {
        return {
          status: 'error',
          message:
            'Egress gateway routing cannot be enforced while feature.firewall is disabled.',
        };
      }
      return app.networkPolicyEnabled
        ? {
            status: 'error',
            message:
              'Restricted networking cannot be enforced while feature.firewall is disabled.',
          }
        : { status: 'skipped', message: 'Firewall enforcement is disabled.' };
    }
    if (!app.containerId) {
      return {
        status: 'skipped',
        message: 'Container has not been created yet.',
      };
    }
    if (!requiresFirewallPolicy(app)) {
      await this.remove(app, app.containerId, generation);
      return {
        status: 'skipped',
        message: 'Network policy is disabled for this application.',
      };
    }

    return this.applyRestrictedPolicy(app, generation);
  }

  refreshViewerPolicy(app: NetworkPolicyTarget) {
    this.features.assertEnabled('feature.firewall');
    return this.applyRestrictedPolicy(app, Date.now(), true);
  }

  private async applyRestrictedPolicy(
    app: NetworkPolicyTarget,
    generation: number,
    refresh = false,
  ): Promise<AppliedNetworkPolicy> {
    const policy = await this.resolvePolicy(app, generation);
    if (!policy) {
      return {
        status: 'skipped',
        message: 'Container network address is not available yet.',
      };
    }

    try {
      await this.applyAgentPolicy(app.id, policy.agentPolicy, refresh);
      return {
        status: 'applied',
        message: policy.message,
        ...(policy.warning ? { warning: policy.warning } : {}),
      };
    } catch (error) {
      if (error instanceof FirewallAgentStaleError) {
        // The agent keeps the newer rules it holds; nothing is removed here.
        this.logger.warn(
          `Firewall agent holds a newer policy for ${app.id} (generation ${generation}, revision ${app.networkPolicyRevision}); kept its current rules.`,
        );
        return {
          status: 'error',
          message: staleApplicationPolicyMessage,
          stale: true,
        };
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Firewall agent request failed.';
      this.logger.error(
        `Could not apply firewall policy for ${app.id}: ${message}`,
      );
      return { status: 'error', message };
    }
  }

  /**
   * Sends the policies of every kind of machine as one complete snapshot; the
   * agent removes the rules of everything else. `startedAt` must be taken
   * before this call, so that a change made meanwhile wins.
   */
  async reconcile(startedAt: number) {
    if (!this.features.isEnabled('feature.firewall')) return;
    const targets = await readPolicyTargets(this.sources);
    const result = await this.reconcileRestrictedRuntimes(
      targets.map(({ target }) => target),
      startedAt,
    );
    if (result.superseded) throw new FirewallReconciliationSupersededError();
    if (!result.complete) {
      throw new ServiceUnavailableException(
        'Firewall reconciliation is incomplete. Existing rules were retained for unverified runtimes.',
      );
    }
  }

  restoreAtStartup(apps: RestrictedRuntimePolicyTarget[], startedAt: number) {
    return this.reconcileRestrictedRuntimes(apps, startedAt);
  }

  private async reconcileRestrictedRuntimes(
    apps: RestrictedRuntimePolicyTarget[],
    startedAt: number,
  ): Promise<RuntimeReconciliation> {
    if (!this.features.isEnabled('feature.firewall')) {
      return { complete: true, unverified: [] };
    }
    const observations = await mapWithConcurrency(
      apps,
      POLICY_CONCURRENCY,
      (app) => this.prepareRuntimePolicy(app, startedAt),
    );
    const live = observations.filter(
      (observation) => observation.state === 'live',
    );
    const ready = live.flatMap(({ app, policy }) =>
      policy ? [{ applicationId: app.id, ...policy }] : [],
    );

    if (
      observations.every(({ state }) => state !== 'uncertain') &&
      live.length === ready.length
    ) {
      try {
        const response = await this.agent.reconcile(ready, startedAt);
        if (response.status !== 'applied') {
          throw new Error(
            'The firewall agent did not acknowledge the reconciliation snapshot.',
          );
        }
        return { complete: true, unverified: [] };
      } catch (error) {
        if (error instanceof FirewallAgentStaleError) {
          // A newer complete snapshot is committed; per-app writes at this
          // older generation would be fenced too, so leave its rules alone.
          this.logger.warn(
            `Firewall agent holds a newer reconciliation snapshot than ${startedAt}; kept its current rules.`,
          );
          return {
            complete: false,
            superseded: true,
            unverified: live.map(({ app }) => app),
          };
        }
        this.logger.warn(
          `Could not apply the firewall snapshot: ${getErrorMessage(error)}`,
        );
      }
    }

    // An incomplete snapshot would remove rules for runtimes we could not verify.
    const unverified = await mapWithConcurrency(
      observations.filter((observation) => observation.state !== 'inactive'),
      POLICY_CONCURRENCY,
      async (observation) => {
        const { app } = observation;
        if (observation.state === 'uncertain' || !observation.policy)
          return app;
        try {
          await this.applyAgentPolicy(app.id, observation.policy);
          return null;
        } catch (error) {
          this.logger.warn(
            `Could not apply firewall policy for ${app.id}: ${getErrorMessage(error)}`,
          );
          return app;
        }
      },
    );
    return {
      complete: false,
      unverified: unverified.filter((app) => app !== null),
    };
  }

  private async prepareRuntimePolicy(
    app: RestrictedRuntimePolicyTarget,
    generation: number,
  ): Promise<RuntimePolicyObservation> {
    const runtime = await this.runtimes.observeStartupRuntime(app);
    if (runtime.state === 'uncertain') {
      this.logger.warn(
        `Could not verify runtime for firewall reconciliation (${app.id}): ${runtime.reason}`,
      );
      return { state: 'uncertain', app };
    }
    if (runtime.state === 'inactive') return runtime;

    if (runtime.address) {
      try {
        const { agentPolicy } = await this.policyForAddress(
          app,
          app.containerId,
          runtime.address,
          generation,
        );
        return { state: 'live', app, policy: agentPolicy };
      } catch (error) {
        this.logger.warn(
          `Could not resolve firewall policy for ${app.id}: ${getErrorMessage(error)}`,
        );
      }
    } else {
      this.logger.warn(
        `No runtime IPv4 address for firewall reconciliation (${app.id}).`,
      );
    }
    return { state: 'live', app, policy: null };
  }

  private async applyAgentPolicy(
    appId: string,
    policy: FirewallAgentPolicy,
    refresh = false,
  ) {
    const response = refresh
      ? await this.agent.refresh(appId, policy)
      : await this.agent.apply(appId, policy);
    if (response.status !== 'applied') {
      throw new Error(
        'The firewall agent did not acknowledge the application policy.',
      );
    }
  }

  /**
   * Protects a device before its container starts. A routed device whose
   * container has its fixed IP gets its full policy now, so Android's first
   * traffic already goes through the gateway. Otherwise the whole per-app
   * subnet is blocked until the live policy is installed; release that guard
   * with the returned token.
   */
  async guardStartup(app: NetworkPolicyTarget): Promise<StartupGuard> {
    this.features.assertEnabled('feature.firewall');
    if (app.egressGatewayId && app.containerId && app.networkIp) {
      const fixedIp = await this.networks.getDeviceFixedIp(
        ownerOf(app),
        app.networkName,
      );
      if (fixedIp === app.networkIp) {
        const policy = await this.policyForAddress(
          app,
          app.containerId,
          fixedIp,
          Date.now(),
        );
        await this.applyAgentPolicy(app.id, policy.agentPolicy);
        return { token: null, warning: policy.warning };
      }
    }
    return { token: await this.guardSubnet(app), warning: null };
  }

  private async guardSubnet(app: NetworkPolicyTarget) {
    const subnet = await this.networks.getManagedIpv4Subnet(
      ownerOf(app),
      app.networkName,
    );
    const token = randomUUID();
    const result = await this.agent.apply(`startup-${app.id}`, {
      containerId: token,
      containerIp: subnet,
      enabled: true,
      allowCidrs: [],
      generation: Date.now(),
      startup: true,
      ...hostAccess(app),
    });
    if (result.status !== 'applied') {
      throw new Error(
        'The firewall agent did not acknowledge the startup guard.',
      );
    }
    return token;
  }

  async releaseStartupGuard(appId: string, token: string) {
    const result = await this.agent.remove(`startup-${appId}`, token);
    if (result.status !== 'applied') {
      throw new Error('The startup firewall guard could not be released.');
    }
  }

  async removeStartupGuard(appId: string) {
    if (!this.features.isEnabled('feature.firewall')) return;
    await this.agent.remove(`startup-${appId}`).catch((error: unknown) => {
      this.logger.warn(
        `Could not clear startup firewall guard for ${appId}: ${String(error)}`,
      );
    });
  }

  async remove(
    app: Pick<NetworkPolicyTarget, 'id' | 'networkPolicyRevision'>,
    expectedContainerId?: string,
    generation?: number,
  ) {
    if (!this.features.isEnabled('feature.firewall')) return;
    await this.agent
      .remove(
        app.id,
        expectedContainerId,
        generation,
        app.networkPolicyRevision,
      )
      .catch((error) => {
        this.logger.warn(
          `Could not remove firewall policy for ${app.id}: ${
            error instanceof Error
              ? error.message
              : 'unknown firewall agent error'
          }`,
        );
      });
  }

  private async resolvePolicy(app: NetworkPolicyTarget, generation: number) {
    const containerIp = await this.runtimes.getContainerIp(app);
    if (!containerIp || !app.containerId) {
      return null;
    }
    return this.policyForAddress(app, app.containerId, containerIp, generation);
  }

  private async policyForAddress(
    app: NetworkPolicyTarget,
    containerId: string,
    containerIp: string,
    generation: number,
  ): Promise<{
    agentPolicy: FirewallAgentPolicy;
    message: string;
    warning: string | null;
  }> {
    const route = await this.resolveEgressRoute(app);
    const base = {
      containerId,
      containerIp,
      generation,
      revision: app.networkPolicyRevision,
      ...hostAccess(app),
    };
    if (route.kind === 'blocked') {
      // Only Rebroid's own destinations: never the internet without the gateway.
      const destinations = await this.allowedDestinations(app);
      return {
        agentPolicy: {
          ...base,
          enabled: true,
          allowCidrs: destinations.defaultCidrs,
        },
        message: `Blocked internet access until the egress gateway can route. ${route.warning}`,
        warning: route.warning,
      };
    }
    const egress = route.kind === 'routed' ? { egress: route.egress } : {};
    const warning = route.kind === 'routed' ? route.warning : null;
    if (!app.networkPolicyEnabled) {
      return {
        agentPolicy: { ...base, enabled: false, allowCidrs: [], ...egress },
        message: this.withWarning(
          'Applied egress gateway routing without destination filtering.',
          warning,
        ),
        warning,
      };
    }
    const destinations = await this.allowedDestinations(app);
    return {
      agentPolicy: {
        ...base,
        enabled: true,
        allowCidrs: destinations.cidrs,
        ...(app.networkPolicyAllowInternet
          ? { allowInternet: true as const }
          : {}),
        ...egress,
      },
      message: this.withWarning(
        this.appliedMessage(
          destinations,
          app.networkPolicyAllowInternet,
          route.kind === 'routed',
        ),
        warning,
      ),
      warning,
    };
  }

  private async resolveEgressRoute(
    app: NetworkPolicyTarget,
  ): Promise<EgressRoute> {
    const gatewayId = app.egressGatewayId;
    if (!gatewayId) return { kind: 'direct' };
    const [section, sourceBridge, gateways] = await Promise.all([
      this.gateways.resolveEgressSection(gatewayId),
      this.egressNetworks.getBridgeInterface(app.networkName),
      this.gateways.describeGateways([gatewayId]),
    ]);
    const gateway = gateways.get(gatewayId);
    const name = gateway
      ? `Egress gateway ${gateway.name}`
      : 'The egress gateway';
    if (!section) {
      return {
        kind: 'blocked',
        warning: `${name} is not available, so the device has no internet.`,
      };
    }
    if (!sourceBridge) {
      return {
        kind: 'blocked',
        warning:
          'The host does not report the bridge of the device network, so the device has no internet.',
      };
    }
    return {
      kind: 'routed',
      egress: {
        gatewayIp: section.gatewayIp,
        egressBridge: section.egressBridge,
        sourceBridge,
        table: section.table,
      },
      warning:
        gateway && gateway.state !== 'connected'
          ? `${name} is ${egressGatewayStateLabels[gateway.state]}, so the device has no internet until it connects.`
          : null,
    };
  }

  private withWarning(message: string, warning: string | null) {
    return warning ? `${message} ${warning}` : message;
  }

  private async allowedDestinations(
    app: NetworkPolicyTarget,
  ): Promise<AllowedDestinations> {
    const customCidrs = parseAllowCidrs(app.networkPolicyAllowCidrs);
    if (app.reachesRebroid === false) {
      // The configured defaults are for devices and may name Rebroid or the whole internet.
      return {
        cidrs: uniqueStrings(customCidrs),
        defaultCidrs: [],
        customCidrs,
        defaultCidrsCount: 0,
        unresolvedDefaults: [],
      };
    }
    const defaultDestinations = await this.resolveDefaultDestinations(app);
    const sidecarIp = await this.sidecar.getSidecarIp(app.networkName);
    const sidecarCidrs = sidecarIp ? [`${sidecarIp}/32`] : [];
    const defaultCidrs = uniqueStrings([
      ...defaultDestinations.cidrs,
      ...sidecarCidrs,
    ]);
    return {
      cidrs: uniqueStrings([...defaultCidrs, ...customCidrs]),
      defaultCidrs,
      customCidrs,
      defaultCidrsCount: defaultDestinations.cidrs.length + sidecarCidrs.length,
      unresolvedDefaults: defaultDestinations.unresolved,
    };
  }

  private async resolveDefaultDestinations(
    app: NetworkPolicyTarget,
  ): Promise<ResolvedDefaultDestinations> {
    const destinations = this.config.get<string[]>(
      'app.networkPolicy.defaultAllowDestinations',
    ) ?? ['API_IP', 'GATEWAY_IP'];
    const resolved = await Promise.all(
      destinations.map((destination) =>
        this.resolveDefaultDestination(app, destination),
      ),
    );
    return {
      cidrs: uniqueStrings(resolved.flatMap((item) => item.cidrs)),
      unresolved: uniqueStrings(resolved.flatMap((item) => item.unresolved)),
    };
  }

  private async resolveDefaultDestination(
    app: NetworkPolicyTarget,
    destination: string,
  ): Promise<ResolvedDefaultDestinations> {
    const normalized = destination.trim();
    const token = normalized.toUpperCase();

    if (token === 'DEFAULT') {
      const [api, gateway] = await Promise.all([
        this.resolveDefaultDestination(app, 'API_IP'),
        this.resolveDefaultDestination(app, 'GATEWAY_IP'),
      ]);
      return {
        cidrs: uniqueStrings([...api.cidrs, ...gateway.cidrs]),
        unresolved: uniqueStrings([...api.unresolved, ...gateway.unresolved]),
      };
    }

    if (token === 'API_IP' || token === 'ORCHESTRATOR_IP') {
      const cidrs = await this.resolveApiCidrs(app);
      return cidrs.length
        ? { cidrs, unresolved: [] }
        : { cidrs: [], unresolved: [token] };
    }

    if (token === 'GATEWAY_IP') {
      const ip = await this.networks.getNetworkGateway(app.networkName);
      return ip
        ? { cidrs: [`${ip}/32`], unresolved: [] }
        : { cidrs: [], unresolved: [token] };
    }

    if (token === 'INTERNET') return { cidrs: ['0.0.0.0/0'], unresolved: [] };

    const cidr = normalizeIpv4Cidr(normalized);
    return cidr
      ? { cidrs: [cidr], unresolved: [] }
      : { cidrs: [], unresolved: [normalized] };
  }

  private async resolveApiCidrs(app: NetworkPolicyTarget) {
    const configured = (
      this.config.get<string[]>('app.networkPolicy.apiCidrs') ?? []
    )
      .map(normalizeIpv4Cidr)
      .filter((value): value is string => Boolean(value));
    const host = extractHostname(
      this.config.get<string>('app.networkPolicy.apiHost'),
    );
    let hostCidrs: string[] = [];
    if (host) {
      const direct = normalizeIpv4Cidr(host);
      if (direct) {
        hostCidrs = [direct];
      } else {
        try {
          hostCidrs = (await lookup(host, { all: true, family: 4 })).map(
            ({ address }) => `${address}/32`,
          );
        } catch (error) {
          this.logger.warn(
            `Could not resolve NETWORK_POLICY_API_HOST: ${error instanceof Error ? error.message : 'DNS error'}`,
          );
        }
      }
    }

    const orchestratorIp = await this.networks.getOrchestratorIp(
      app.networkName,
    );
    return uniqueStrings([
      ...configured,
      ...hostCidrs,
      ...(orchestratorIp ? [`${orchestratorIp}/32`] : []),
    ]);
  }

  private appliedMessage(
    destinations: AllowedDestinations,
    allowInternet: boolean,
    routed: boolean,
  ) {
    const unresolved = destinations.unresolvedDefaults.length
      ? ` Unresolved defaults: ${destinations.unresolvedDefaults.join(', ')}.`
      : '';
    const scope = allowInternet
      ? 'internet-only outbound policy'
      : 'outbound policy';
    const route = routed ? ' through the egress gateway' : '';
    return `Applied ${scope}${route} with ${destinations.defaultCidrsCount} default destination(s) and ${destinations.customCidrs.length} custom CIDR(s).${unresolved}`;
  }
}
