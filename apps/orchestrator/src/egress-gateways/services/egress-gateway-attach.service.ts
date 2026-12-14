import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import {
  DOCKER_EGRESS_ADAPTER,
  type DockerEgressAdapterPort,
} from '../../docker/contracts/docker-egress-adapter.port';
import {
  DOCKER_EGRESS_NETWORKS,
  EgressRouteConflictError,
  type DockerEgressNetwork,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import type { EgressGateway } from '../persistence/egress-gateway.entity';
import { EgressGatewaysRepository } from '../persistence/egress-gateways.repository';
import {
  EgressGatewayContainerMissingError,
  EgressGatewayNotSupervisedError,
} from '../utils/egress-attach-errors';
import {
  EgressRestartAttachError,
  restartAttach,
  type RestartAttachResult,
} from '../utils/egress-restart-attach';
import { parseMainRoutes, routeSpec } from '../utils/egress-route-split';
import {
  EgressRouteRestoreError,
  EgressRouteSplitError,
  splitAttach,
} from '../utils/egress-split-attach';

/** How an attach reached the network: not needed, by splitting the tunnel's routes, or by a restart. */
type EgressAttachMethod = 'none' | 'route-split' | 'restart';

export interface EgressAttachOutcome extends RestartAttachResult {
  method: EgressAttachMethod;
}

const noRestarts = (
  method: EgressAttachMethod = 'none',
): EgressAttachOutcome => ({
  method,
  restarted: [],
  notRestarted: [],
});

/**
 * What an attach tells the supervisor about the gateway it works on. The
 * supervisor owns the gateway's runtime state; the attach only reports.
 */
export interface EgressAttachRuntime {
  readonly id: string;
  /** What it does now, as `Could not <activity>` would read, with its progress. Throws once the gateway stopped. */
  step(activity: string, progress: string): void;
  /** Runs Rebroid's own network connect, whose engine events are no news. */
  ownAttach<T>(work: () => Promise<T>): Promise<T>;
  /** The egress network was created: routed devices need their routes again. */
  networkCreated(): void;
  /** The container's tunnel routes made Docker refuse the network. */
  routeConflict(containerId: string): void;
  /** The container's namespace changed, or its adapter is gone: start a fresh adapter. */
  adapterReplaced(options?: { removed: boolean }): void;
  /** Why the tunnel's routes may be missing until the container restarts; null when they are in place. */
  routeRestoreFailure(reason: string | null): void;
}

/** A running VPN container to attach, as the attach found it. */
interface AttachTarget {
  gateway: EgressGateway;
  container: { id: string; running: boolean };
  network: DockerEgressNetwork;
}

/**
 * How far an attach may go once Docker refuses the network: `split` adjusts
 * the tunnel's routes for a moment and stops there; `split-then-restart`
 * restarts the container when the split does not work; `restart` restarts it
 * at once. `plainFirst` tries a plain connect before, for a container whose
 * routes are not known to conflict.
 */
interface AttachPolicy {
  restart: 'never' | 'fallback' | 'instead';
  plainFirst: boolean;
}

/**
 * Attaches a gateway's VPN container to its egress network: on the admin's
 * request (attach, rebuild) and when a gateway that keeps it attached sees it
 * recreated. The supervisor runs these while no bring-up runs and passes the
 * gateway's runtime as an `EgressAttachRuntime`.
 */
@Injectable()
export class EgressGatewayAttachService {
  private readonly logger = new Logger(EgressGatewayAttachService.name);

  constructor(
    private readonly gateways: EgressGatewaysRepository,
    @Inject(DOCKER_EGRESS_NETWORKS)
    private readonly networks: DockerEgressNetworksPort,
    @Inject(DOCKER_EGRESS_ADAPTER)
    private readonly adapter: DockerEgressAdapterPort,
  ) {}

  /**
   * Attaches the egress network to the VPN container. A running container is
   * attached without a restart by splitting its tunnel's routes for a moment;
   * with `restart` it is stopped, attached and started instead, and the
   * containers that share its network are restarted. A container already
   * attached is left alone. Throws `EgressRouteSplitError` when the attach
   * without a restart did not work.
   */
  async attach(runtime: EgressAttachRuntime, options: { restart: boolean }) {
    const gateway = await this.requireGateway(runtime.id);
    const container = await this.networks.findContainerByName(
      gateway.containerName,
    );
    if (!container)
      throw new EgressGatewayContainerMissingError(gateway.containerName);
    const outcome = await this.attachFound(
      runtime,
      gateway,
      container,
      await this.ensureNetwork(runtime, gateway),
      { restart: options.restart ? 'instead' : 'never', plainFirst: false },
    );
    if (outcome.method !== 'none')
      this.logger.log(
        `Attached ${gateway.containerName} to network ${gateway.egressNetworkName} on request, ${this.methodSummary(outcome)}`,
      );
    return outcome;
  }

  /**
   * Removes the adapter, recreates a misconfigured egress network and
   * attaches the VPN container again. A running container whose tunnel
   * refuses the network is restarted only when `allowRestart` is set;
   * otherwise the split's failure is thrown.
   */
  async rebuild(runtime: EgressAttachRuntime, allowRestart: boolean) {
    const gateway = await this.requireGateway(runtime.id);
    runtime.step(
      'remove the egress adapter',
      'Rebuilding: removing the egress adapter.',
    );
    await this.adapter.removeAdapter(gateway.id);
    runtime.adapterReplaced({ removed: true });
    const problem = await this.networks.egressNetworkProblem({
      gatewayId: gateway.id,
      networkName: gateway.egressNetworkName,
      bridgeName: this.networks.egressBridgeName(gateway.routeTableSlot),
    });
    if (problem) {
      this.logger.log(
        `Rebuilding egress gateway ${gateway.name} recreates its network: ${problem}`,
      );
      runtime.step(
        `remove network ${gateway.egressNetworkName}`,
        `Rebuilding: removing network ${gateway.egressNetworkName}.`,
      );
      await this.networks.removeEgressNetwork(
        gateway.egressNetworkName,
        gateway.id,
      );
    }
    const ensured = await this.ensureNetwork(runtime, gateway);
    const container = await this.networks.findContainerByName(
      gateway.containerName,
    );
    if (!container) return noRestarts();
    const outcome = await this.attachFound(
      runtime,
      gateway,
      container,
      ensured,
      {
        restart: allowRestart ? 'fallback' : 'never',
        plainFirst: true,
      },
    );
    if (outcome.method === 'restart')
      this.logger.log(
        `Rebuilt egress gateway ${gateway.name}, ${this.methodSummary(outcome)}`,
      );
    return outcome;
  }

  /**
   * Re-attaches a running VPN container that Docker refused, for a gateway
   * that keeps it attached: splits its tunnel routes for a moment and, only
   * here without the admin asking, falls back to restarting it.
   */
  async autoAttach(
    runtime: EgressAttachRuntime,
    gateway: EgressGateway,
    containerId: string,
  ) {
    const { network } = await this.ensureNetwork(runtime, gateway);
    const outcome = await this.attachRunning(
      runtime,
      { gateway, container: { id: containerId, running: true }, network },
      { restart: 'fallback', plainFirst: false },
    );
    this.logger.log(
      `Re-attached ${gateway.containerName} to network ${network.name} automatically, ${this.methodSummary(outcome)}`,
    );
    return outcome;
  }

  /** The gateway's egress network, created when missing; `created` says it was. */
  async ensureNetwork(
    runtime: EgressAttachRuntime,
    gateway: EgressGateway,
  ): Promise<{ network: DockerEgressNetwork; created: boolean }> {
    runtime.step(
      `inspect network ${gateway.egressNetworkName}`,
      `Checking network ${gateway.egressNetworkName}.`,
    );
    const existing = await this.networks.inspectEgressNetwork(
      gateway.egressNetworkName,
    );
    if (existing) return { network: existing, created: false };
    runtime.step(
      `create network ${gateway.egressNetworkName}`,
      `Creating network ${gateway.egressNetworkName}.`,
    );
    const network = await this.networks.createEgressNetwork({
      gatewayId: gateway.id,
      networkName: gateway.egressNetworkName,
      bridgeName: this.networks.egressBridgeName(gateway.routeTableSlot),
    });
    runtime.networkCreated();
    return { network, created: true };
  }

  /** Throws `EgressGatewayNotSupervisedError` for a gateway deleted meanwhile. */
  async requireGateway(id: string) {
    const gateway = await this.gateways.findById(id);
    if (!gateway) throw new EgressGatewayNotSupervisedError(id);
    return gateway;
  }

  /** Leaves an attached container alone and attaches a stopped one for its next start. */
  private async attachFound(
    runtime: EgressAttachRuntime,
    gateway: EgressGateway,
    container: { id: string; running: boolean; networkNames: string[] },
    { network, created }: { network: DockerEgressNetwork; created: boolean },
    policy: AttachPolicy,
  ) {
    if (!created && container.networkNames.includes(network.name))
      return noRestarts();
    if (!container.running) {
      await runtime.ownAttach(() =>
        this.networks.attachContainer(
          container.id,
          network.name,
          network.vpnContainerIp,
        ),
      );
      return noRestarts();
    }
    return this.attachRunning(runtime, { gateway, container, network }, policy);
  }

  /** The ladder every attach of a running container climbs: plain connect, route split, restart. */
  private async attachRunning(
    runtime: EgressAttachRuntime,
    target: AttachTarget,
    policy: AttachPolicy,
  ): Promise<EgressAttachOutcome> {
    const { gateway, container, network } = target;
    if (policy.restart !== 'instead') {
      if (policy.plainFirst) {
        try {
          await runtime.ownAttach(() =>
            this.networks.attachContainer(
              container.id,
              network.name,
              network.vpnContainerIp,
            ),
          );
          return noRestarts();
        } catch (error) {
          if (!(error instanceof EgressRouteConflictError)) throw error;
          runtime.routeConflict(container.id);
        }
      }
      try {
        await this.splitAttach(runtime, target);
        return noRestarts('route-split');
      } catch (error) {
        if (!(error instanceof EgressRouteSplitError)) throw error;
        if (policy.restart === 'never') throw error;
        this.logger.warn(
          `Could not attach ${gateway.containerName} without a restart (${getErrorMessage(error)}); restarting it.`,
        );
      }
    }
    const result = await this.restartAttach(runtime, target);
    return { method: 'restart', ...result };
  }

  /**
   * Attaches a running VPN container without restarting it: a short-lived
   * helper in its namespace splits the tunnel's routes that cover the egress
   * subnet, Docker connects the network, and the helper puts them back. A
   * failure to put them back keeps the gateway failed until the container
   * restarts.
   */
  private async splitAttach(
    runtime: EgressAttachRuntime,
    { gateway, container, network }: AttachTarget,
  ) {
    runtime.step(
      `adjust ${gateway.containerName}'s routes to attach network ${network.name}`,
      `Adjusting ${gateway.containerName}'s tunnel routes for a moment to attach network ${network.name}.`,
    );
    const helper = (
      command: 'routes' | 'route-apply',
      env?: Record<string, string>,
    ) =>
      this.adapter.runRouteHelper({
        gatewayId: gateway.id,
        vpnContainerId: container.id,
        command,
        env,
      });
    try {
      const result = await runtime.ownAttach(() =>
        splitAttach(
          {
            readRoutes: async () => parseMainRoutes(await helper('routes')),
            applyRoutes: async (change) => {
              await helper('route-apply', {
                ROUTE_ADD: change.add.map(routeSpec).join('\n'),
                ROUTE_DELETE: change.remove.map(routeSpec).join('\n'),
              });
            },
            connect: async () => {
              await this.networks.attachContainer(
                container.id,
                network.name,
                network.vpnContainerIp,
              );
            },
          },
          {
            containerName: gateway.containerName,
            networkName: network.name,
            egressSubnet: network.subnet,
          },
        ),
      );
      runtime.routeRestoreFailure(null);
      runtime.adapterReplaced();
      if (result.leftoversRemoved)
        this.logger.log(
          `Removed ${result.leftoversRemoved} temporary routes an interrupted attach left in ${gateway.containerName}.`,
        );
      return result;
    } catch (error) {
      if (error instanceof EgressRouteRestoreError) {
        runtime.routeRestoreFailure(error.message);
        this.logger.error(
          `Egress gateway ${gateway.name}: ${error.message} (${getErrorMessage(error.cause)})`,
        );
      }
      throw error;
    }
  }

  private async restartAttach(
    runtime: EgressAttachRuntime,
    { gateway, container, network }: AttachTarget,
  ) {
    runtime.step(
      `restart ${gateway.containerName} to attach network ${network.name}`,
      `Restarting ${gateway.containerName} to attach network ${network.name}.`,
    );
    runtime.adapterReplaced();
    // Its start events are ignored while this runs: say here that the restart gave the namespace fresh routes.
    const restarted = () => {
      if (container.running) runtime.routeRestoreFailure(null);
    };
    try {
      const result = await runtime.ownAttach(() =>
        restartAttach(this.networks, {
          containerId: container.id,
          containerName: gateway.containerName,
          networkName: network.name,
          ipv4: network.vpnContainerIp,
          running: container.running,
        }),
      );
      restarted();
      return result;
    } catch (error) {
      // Thrown only once the container was stopped, so its old namespace is gone.
      if (error instanceof EgressRestartAttachError) restarted();
      throw error;
    }
  }

  private methodSummary(outcome: EgressAttachOutcome) {
    if (outcome.method === 'route-split') return 'without a restart.';
    const parts = [
      outcome.restarted.length
        ? `; restarted ${outcome.restarted.join(', ')}`
        : '',
      outcome.notRestarted.length
        ? `; could not restart ${outcome.notRestarted.map(({ name, detail }) => `${name} (${detail})`).join(', ')}`
        : '',
    ];
    return `restarting it${parts.join('')}.`;
  }
}
