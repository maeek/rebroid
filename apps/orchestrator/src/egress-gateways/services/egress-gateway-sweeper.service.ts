import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import {
  DOCKER_EGRESS_ADAPTER,
  type DockerEgressAdapterPort,
} from '../../docker/contracts/docker-egress-adapter.port';
import {
  DOCKER_EGRESS_NETWORKS,
  type DockerEgressNetworkSummary,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import type { EgressGateway } from '../persistence/egress-gateway.entity';
import { EgressGatewaysRepository } from '../persistence/egress-gateways.repository';

/**
 * Removes this stack's egress Docker resources that no gateway owns or uses
 * any more. A gateway whose resources are being made or changed holds them,
 * so the sweep leaves them alone.
 */
@Injectable()
export class EgressGatewaySweeperService {
  private readonly logger = new Logger(EgressGatewaySweeperService.name);
  /** How many holds each gateway has now. */
  private readonly held = new Map<string, number>();
  /**
   * Gateways held at any time since the sweep in progress started. A create
   * that finished meanwhile has released its hold, but the sweep may have
   * listed the gateways before its record existed.
   */
  private heldDuringSweep = new Set<string>();
  private sweeping: Promise<void> | null = null;

  constructor(
    private readonly gateways: EgressGatewaysRepository,
    @Inject(DOCKER_EGRESS_NETWORKS)
    private readonly networks: DockerEgressNetworksPort,
    @Inject(DOCKER_EGRESS_ADAPTER)
    private readonly adapter: DockerEgressAdapterPort,
  ) {}

  /**
   * Keeps the gateway's Docker resources from the sweep while they are made
   * or changed, such as by a create that has made the network but not yet
   * stored the gateway, and from a sweep that started before the record was
   * stored. Returns a release.
   */
  hold(gatewayId: string) {
    this.held.set(gatewayId, (this.held.get(gatewayId) ?? 0) + 1);
    this.heldDuringSweep.add(gatewayId);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const count = (this.held.get(gatewayId) ?? 1) - 1;
      if (count > 0) this.held.set(gatewayId, count);
      else this.held.delete(gatewayId);
    };
  }

  /**
   * Removes this stack's egress networks and adapters that no gateway owns or
   * uses any more, such as those a delete left when Docker did not answer, or
   * an old network of a gateway that was added again, and route helpers an
   * interrupted attach left. One failure does not stop the rest. A sweep in
   * progress is shared.
   */
  sweep() {
    if (!this.sweeping) {
      this.heldDuringSweep = new Set(this.held.keys());
      this.sweeping = this.removeStale().finally(() => {
        this.sweeping = null;
        this.heldDuringSweep = new Set();
      });
    }
    return this.sweeping;
  }

  private kept(gatewayId: string) {
    return this.held.has(gatewayId) || this.heldDuringSweep.has(gatewayId);
  }

  private async removeStale() {
    let gateways: EgressGateway[];
    let networks: DockerEgressNetworkSummary[];
    let adapterIds: string[];
    try {
      [gateways, networks, adapterIds] = await Promise.all([
        this.gateways.list(),
        this.networks.listEgressNetworks(),
        this.adapter.listAdapterGatewayIds(),
      ]);
    } catch (error) {
      this.logger.warn(
        `Could not look for leftover egress networks and adapters: ${getErrorMessage(error)}`,
      );
      return;
    }
    const networkOf = new Map(
      gateways.map(({ id, egressNetworkName }) => [id, egressNetworkName]),
    );
    for (const network of networks) {
      const current = networkOf.get(network.gatewayId);
      if (current === network.name || this.kept(network.gatewayId)) continue;
      try {
        await this.networks.removeEgressNetwork(
          network.name,
          network.gatewayId,
        );
        this.logger.log(
          current === undefined
            ? `Removed egress network ${network.name} of deleted egress gateway ${network.gatewayId}.`
            : `Removed egress network ${network.name}, which egress gateway ${network.gatewayId} no longer uses.`,
        );
      } catch (error) {
        this.logger.warn(
          `Could not remove stale egress network ${network.name}: ${getErrorMessage(error)}`,
        );
      }
    }
    try {
      const helpers = await this.adapter.removeStaleRouteHelpers();
      if (helpers.length)
        this.logger.log(
          `Removed ${helpers.length} egress route helper${helpers.length === 1 ? '' : 's'} an interrupted attach left.`,
        );
    } catch (error) {
      this.logger.warn(
        `Could not remove leftover egress route helpers: ${getErrorMessage(error)}`,
      );
    }
    for (const gatewayId of adapterIds) {
      if (networkOf.has(gatewayId) || this.kept(gatewayId)) continue;
      try {
        await this.adapter.removeAdapter(gatewayId);
        this.logger.log(
          `Removed the egress adapter of deleted egress gateway ${gatewayId}.`,
        );
      } catch (error) {
        this.logger.warn(
          `Could not remove the egress adapter of deleted egress gateway ${gatewayId}: ${getErrorMessage(error)}`,
        );
      }
    }
  }
}
