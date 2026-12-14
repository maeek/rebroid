import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { SerialQueue } from '../../common/serial-queue';
import {
  DOCKER_EGRESS_ADAPTER,
  type DockerEgressAdapterHealth,
  type DockerEgressAdapterPort,
  type DockerEgressAdapterRequest,
} from '../../docker/contracts/docker-egress-adapter.port';
import {
  DOCKER_EGRESS_NETWORKS,
  EgressRouteConflictError,
  type DockerContainerWatchEvent,
  type DockerEgressNetwork,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  EgressGatewayComposeNetwork,
  EgressGatewayProblemCode,
  EgressGatewayState,
  EgressRouteReapplier,
} from '../contracts/egress-gateways.port';
import type { EgressGateway } from '../persistence/egress-gateway.entity';
import { EgressGatewaysRepository } from '../persistence/egress-gateways.repository';
import {
  initialEgressGatewayHealth,
  isEgressAdapterHealthy,
  observeEgressGateway,
  unhealthyAdapterReason,
  type EgressGatewayHealth,
  type EgressGatewayObservation,
} from '../utils/egress-gateway-health';
import { dockerErrorDetail } from '../utils/egress-error-detail';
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
import { EgressGatewayEventsService } from './egress-gateway-events.service';

/** How often each gateway's adapter health is read. */
export const EGRESS_HEALTH_POLL_MS = 5_000;
/** Re-checks the container, network and adapter even without engine events. */
const FULL_RECONCILE_MS = 60_000;
/** Coalesces the burst of events a container recreate produces. */
const EVENT_DEBOUNCE_MS = 1_000;
const EGRESS_RETRY_MIN_MS = 5_000;
export const EGRESS_RETRY_MAX_MS = 5 * 60_000;
/** A gateway down this long gets a fresh adapter, in case its namespace went stale. */
const ADAPTER_RESTART_AFTER_MS = 5 * 60_000;
/** How long `stop` waits for a change in progress before it lets the caller go on. */
export const EGRESS_STOP_WAIT_MS = 3_000;
/** A bring-up running this long is reported as waiting for Docker. */
const SLOW_RECONCILE_MS = 30_000;
/** Network events this soon after Rebroid's own attach are its own. */
const OWN_ATTACH_QUIET_MS = 3_000;
/** Automatic re-attaches in a row that may fail before Rebroid stops restarting the VPN container. */
const EGRESS_AUTO_ATTACH_ATTEMPTS = 3;

/** Rebroid does not supervise the gateway, for example while egress gateways are off. */
export class EgressGatewayNotSupervisedError extends Error {
  constructor(id: string) {
    super(`Rebroid does not supervise egress gateway ${id} now.`);
    this.name = 'EgressGatewayNotSupervisedError';
  }
}

/** The VPN container is missing, so there is nothing to attach. */
export class EgressGatewayContainerMissingError extends Error {
  constructor(readonly containerName: string) {
    super(
      `No container named ${containerName} exists. Start it, or edit this gateway to choose another container.`,
    );
    this.name = 'EgressGatewayContainerMissingError';
  }
}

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

interface GatewayRuntime {
  readonly id: string;
  readonly containerName: string;
  readonly networkName: string;
  health: EgressGatewayHealth;
  unwatch: () => void;
  stopped: boolean;
  /** Aborts the bring-up's waits when the gateway stops being supervised. */
  readonly controller: AbortController;
  /** Last known VPN container state; null until first checked. */
  containerRunning: boolean | null;
  containerId: string | null;
  composeService: string | null;
  composeNetworks: EgressGatewayComposeNetwork[];
  /** The container whose tunnel routes last made Docker refuse the egress network. */
  conflictContainerId: string | null;
  /**
   * The container a recreate or restart (re)started without the egress
   * network, which a gateway that keeps it attached re-attaches by itself;
   * null when nothing is due. Only container lifecycle events and a changed
   * container ID set it, so an ordinary reconcile, a manual attach or
   * rebuild, or turning Keep attached on never re-attaches anything.
   */
  autoAttachFor: string | null;
  /** Automatic re-attaches of `autoAttachFor` so far. */
  autoAttachAttempts: number;
  /** Rebroid itself is stopping and starting the VPN container: its events are no news. */
  exclusive: boolean;
  /** The egress network was recreated: device routes must be installed again. */
  reapplyRoutes: boolean;
  /** Why the tunnel's routes may be missing after a route split; null when they are in place. */
  routeRestoreFailure: string | null;
  /** The adapter's settings when this process last started it. */
  adapterSignature: string | null;
  adapterStartedAt: number | null;
  /** The VPN container restarted or was replaced: its namespace changed. */
  restartAdapter: boolean;
  bridgeInterface: string | null;
  lastReconciledAt: number;
  reconcileStartedAt: number;
  /** What the bring-up is doing, as `Could not <activity>` would read. */
  activity: string;
  lastAttachAt: number;
  retryDelayMs: number;
  timer?: ReturnType<typeof setTimeout>;
  reconciling: Promise<void> | null;
  reconcileAgain: boolean;
  polling: boolean;
}

const sameContainer = (left: string | null, right: string | null) =>
  Boolean(
    left &&
    right &&
    (left === right || left.startsWith(right) || right.startsWith(left)),
  );

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

const retryIn = (ms: number) =>
  ms >= 60_000
    ? `${Math.round(ms / 60_000)} min`
    : `${Math.round(ms / 1000)} seconds`;

const routeConflictReason = (
  containerName: string,
  error: EgressRouteConflictError,
) => {
  const routes = error.route
    ? `the tunnel's route ${error.route} covers`
    : "the tunnel's routes cover";
  return (
    `Docker cannot attach network ${error.networkName} to ${containerName} while its VPN tunnel is up: ${routes} every address. ` +
    `Use Attach for me: Rebroid adjusts the tunnel's routes for a moment to attach the network, without restarting anything. ` +
    `Docker keeps the network attached across restarts; recreating the container drops it unless Keep attached is on.`
  );
};

const adapterStoppedReason = (health: DockerEgressAdapterHealth) => {
  if (health.state === 'missing')
    return 'The egress adapter container is gone.';
  const code =
    health.exit?.code === null || health.exit?.code === undefined
      ? ''
      : ` (exit code ${health.exit.code})`;
  const output = health.exit?.output ? `: ${health.exit.output}` : '.';
  return `The egress adapter stopped${code}${output}`;
};

/**
 * Keeps each gateway's VPN container attached to its egress network with an
 * adapter in its namespace, follows engine events for the container by name,
 * and tracks the gateway's state from the adapter's health. A failing
 * bring-up backs off up to five minutes; engine events still retry at once.
 * While egress gateways are off it leaves the engine alone: no device can be
 * routed then.
 */
@Injectable()
export class EgressGatewaySupervisorService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EgressGatewaySupervisorService.name);
  private readonly runtimes = new Map<string, GatewayRuntime>();
  private readonly reappliers = new Set<EgressRouteReapplier>();
  private pollTimer?: ReturnType<typeof setInterval>;
  private destroyed = false;
  private following = false;
  private swept = false;
  private readonly held = new Set<string>();
  /**
   * Gateways held at any time since the sweep in progress started. A create
   * that finished meanwhile has released its hold, but the sweep may have
   * listed the gateways before its record existed.
   */
  private heldDuringSweep = new Set<string>();
  private sweeping: Promise<void> | null = null;
  private readonly featureChanges = new SerialQueue();
  private unsubscribeFeatures?: () => void;

  constructor(
    private readonly gateways: EgressGatewaysRepository,
    @Inject(DOCKER_EGRESS_NETWORKS)
    private readonly networks: DockerEgressNetworksPort,
    @Inject(DOCKER_EGRESS_ADAPTER)
    private readonly adapter: DockerEgressAdapterPort,
    private readonly events: EgressGatewayEventsService,
    private readonly features: FeatureFlagsService,
  ) {}

  /** Follows the feature: re-discovers every gateway while it is on and stops while it is off. */
  async onApplicationBootstrap() {
    this.unsubscribeFeatures = this.features.subscribe(
      () => void this.followFeature(),
    );
    await this.followFeature();
  }

  onModuleDestroy() {
    this.destroyed = true;
    this.unsubscribeFeatures?.();
    this.unsubscribeFeatures = undefined;
    clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    for (const runtime of this.runtimes.values()) this.release(runtime);
    this.runtimes.clear();
  }

  /** Starts following the gateway's container; already supervised, or the feature off, is not an error. */
  supervise(
    gateway: Pick<EgressGateway, 'id' | 'containerName' | 'egressNetworkName'>,
  ) {
    if (
      this.destroyed ||
      !this.featureEnabled() ||
      this.runtimes.has(gateway.id)
    )
      return;
    const runtime: GatewayRuntime = {
      id: gateway.id,
      containerName: gateway.containerName,
      networkName: gateway.egressNetworkName,
      health: initialEgressGatewayHealth(),
      unwatch: () => undefined,
      stopped: false,
      controller: new AbortController(),
      containerRunning: null,
      containerId: null,
      composeService: null,
      composeNetworks: [],
      conflictContainerId: null,
      autoAttachFor: null,
      autoAttachAttempts: 0,
      exclusive: false,
      reapplyRoutes: false,
      routeRestoreFailure: null,
      adapterSignature: null,
      adapterStartedAt: null,
      restartAdapter: false,
      bridgeInterface: null,
      lastReconciledAt: 0,
      reconcileStartedAt: 0,
      activity: `look up the VPN container ${gateway.containerName}`,
      lastAttachAt: 0,
      retryDelayMs: EGRESS_RETRY_MIN_MS,
      reconciling: null,
      reconcileAgain: false,
      polling: false,
    };
    this.runtimes.set(gateway.id, runtime);
    runtime.unwatch = this.networks.watchContainerEvents(
      gateway.containerName,
      (event) => this.onContainerEvent(runtime, event),
    );
    this.pollTimer ??= setInterval(() => this.pollAll(), EGRESS_HEALTH_POLL_MS);
    this.pollTimer.unref?.();
  }

  /** Brings the gateway's network and adapter up now and waits for it. */
  async reconcileNow(id: string) {
    const runtime = this.runtimes.get(id);
    if (runtime) await this.runReconcile(runtime);
  }

  /**
   * Stops supervising: cancels retries and aborts the bring-up's waits, then
   * waits up to `waitMs` for a change in progress. `idle` settles when that
   * change has finished, which a Docker call that hangs can delay; `settled`
   * says whether it finished in time, so the caller can clean up again after.
   */
  async stop(id: string, waitMs = EGRESS_STOP_WAIT_MS) {
    const runtime = this.runtimes.get(id);
    if (!runtime) return { settled: true, idle: Promise.resolve() };
    this.runtimes.delete(id);
    this.release(runtime);
    if (!this.runtimes.size) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    const idle = (runtime.reconciling ?? Promise.resolve()).catch(
      () => undefined,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settled = await Promise.race([
      idle.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), waitMs);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);
    if (!settled)
      this.logger.warn(
        `Egress gateway ${id} stopped while Docker was still busy with "${runtime.activity}"; its cleanup runs again when Docker answers.`,
      );
    return { settled, idle };
  }

  state(id: string): EgressGatewayState {
    return this.runtimes.get(id)?.health.state ?? 'reconnecting';
  }

  /** The gateway's state with what is happening and what to do next. */
  describe(id: string): {
    state: EgressGatewayState;
    reason: string | null;
    problem: EgressGatewayProblemCode | null;
    composeService: string | null;
    composeNetworks: EgressGatewayComposeNetwork[];
  } {
    const runtime = this.runtimes.get(id);
    if (!runtime) {
      return {
        state: 'reconnecting',
        reason: this.featureEnabled()
          ? 'Rebroid is starting to supervise this gateway.'
          : 'Egress gateways are off, so Rebroid does not supervise this gateway.',
        problem: null,
        composeService: null,
        composeNetworks: [],
      };
    }
    return {
      state: runtime.health.state,
      reason: runtime.health.reason,
      problem: runtime.health.problem,
      composeService: runtime.composeService,
      composeNetworks: runtime.composeNetworks,
    };
  }

  /** Whether the container's tunnel routes made Docker refuse the egress network. */
  hadRouteConflict(id: string, containerId: string) {
    return this.runtimes.get(id)?.conflictContainerId === containerId;
  }

  /**
   * Attaches the egress network to the VPN container and brings the gateway
   * up. A running container is attached without a restart by splitting its
   * tunnel's routes for a moment; with `restart` it is stopped, attached and
   * started instead, and the containers that share its network are restarted.
   * A container already attached is left alone. Throws
   * `EgressRouteSplitError` when the attach without a restart did not work.
   */
  attach(id: string, options: { restart: boolean }) {
    return this.runExclusive(id, async (runtime) => {
      const { gateway, container } = await this.requireContainer(runtime);
      const { network, created } = await this.ensureNetwork(runtime, gateway);
      runtime.reapplyRoutes ||= created;
      if (!created && container.networkNames.includes(network.name))
        return noRestarts();
      if (!container.running) {
        await this.networks.attachContainer(
          container.id,
          network.name,
          network.vpnContainerIp,
        );
        return noRestarts();
      }
      if (!options.restart) {
        await this.splitAttach(runtime, gateway, container.id, network);
        this.logger.log(
          `Attached ${gateway.containerName} to network ${network.name} on request, without a restart.`,
        );
        return noRestarts('route-split');
      }
      const result = await this.restartAttach(runtime, gateway, container, {
        networkName: network.name,
        ipv4: network.vpnContainerIp,
      });
      this.logger.log(
        `Attached ${gateway.containerName} to network ${network.name} on request, restarting it${this.restartSummary(result)}`,
      );
      return { method: 'restart' as const, ...result };
    });
  }

  /**
   * Removes the adapter, recreates a misconfigured egress network, attaches the
   * VPN container again and brings the gateway up. A running container whose
   * tunnel refuses the network is restarted only when `allowRestart` is set;
   * otherwise the route conflict is thrown.
   */
  rebuild(id: string, allowRestart: boolean) {
    return this.runExclusive(id, async (runtime) => {
      const gateway = await this.requireGateway(runtime);
      this.step(
        runtime,
        'remove the egress adapter',
        'Rebuilding: removing the egress adapter.',
      );
      await this.adapter.removeAdapter(gateway.id);
      runtime.adapterSignature = null;
      runtime.restartAdapter = true;
      const problem = await this.networks.egressNetworkProblem({
        gatewayId: gateway.id,
        networkName: gateway.egressNetworkName,
        bridgeName: this.networks.egressBridgeName(gateway.routeTableSlot),
      });
      if (problem) {
        this.logger.log(
          `Rebuilding egress gateway ${gateway.name} recreates its network: ${problem}`,
        );
        this.step(
          runtime,
          `remove network ${gateway.egressNetworkName}`,
          `Rebuilding: removing network ${gateway.egressNetworkName}.`,
        );
        await this.networks.removeEgressNetwork(
          gateway.egressNetworkName,
          gateway.id,
        );
      }
      const { network, created } = await this.ensureNetwork(runtime, gateway);
      runtime.reapplyRoutes ||= created;
      const container = await this.networks.findContainerByName(
        gateway.containerName,
      );
      if (!container) return noRestarts();
      if (!created && container.networkNames.includes(network.name))
        return noRestarts();
      if (!container.running) {
        await this.networks.attachContainer(
          container.id,
          network.name,
          network.vpnContainerIp,
        );
        return noRestarts();
      }
      try {
        runtime.lastAttachAt = Date.now();
        await this.networks.attachContainer(
          container.id,
          network.name,
          network.vpnContainerIp,
        );
        runtime.lastAttachAt = Date.now();
        return noRestarts();
      } catch (error) {
        if (!(error instanceof EgressRouteConflictError)) throw error;
        runtime.conflictContainerId = container.id;
      }
      try {
        await this.splitAttach(runtime, gateway, container.id, network);
        return noRestarts('route-split');
      } catch (error) {
        if (!(error instanceof EgressRouteSplitError) || !allowRestart)
          throw error;
      }
      const result = await this.restartAttach(runtime, gateway, container, {
        networkName: network.name,
        ipv4: network.vpnContainerIp,
      });
      this.logger.log(
        `Rebuilt egress gateway ${gateway.name}, restarting ${gateway.containerName}${this.restartSummary(result)}`,
      );
      return { method: 'restart' as const, ...result };
    });
  }

  /**
   * Keeps gateways' Docker resources from the stale sweep while a create has
   * made the network but not yet stored the gateway, and from a sweep that
   * started before the record was stored. Returns a release.
   */
  holdResources(id: string) {
    this.held.add(id);
    this.heldDuringSweep.add(id);
    return () => {
      this.held.delete(id);
    };
  }

  /**
   * Removes this stack's egress networks and adapters that no gateway owns or
   * uses any more, such as those a delete left when Docker did not answer, or
   * an old network of a gateway that was added again, and route helpers an
   * interrupted attach left. One failure does not stop the rest.
   */
  sweepStale() {
    if (!this.sweeping) {
      this.heldDuringSweep = new Set(this.held);
      this.sweeping = this.removeStale().finally(() => {
        this.sweeping = null;
        this.heldDuringSweep = new Set();
      });
    }
    return this.sweeping;
  }

  /** The egress network's host bridge as last inspected; null before the first check. */
  bridgeInterface(id: string) {
    return this.runtimes.get(id)?.bridgeInterface ?? null;
  }

  registerReapplier(reapplier: EgressRouteReapplier) {
    this.reappliers.add(reapplier);
    return () => {
      this.reappliers.delete(reapplier);
    };
  }

  private featureEnabled() {
    return this.features.isEnabled('feature.egress-gateways');
  }

  private followFeature() {
    return this.featureChanges.run(async () => {
      if (this.destroyed) return;
      if (!this.featureEnabled()) {
        if (!this.following) return;
        this.following = false;
        for (const id of [...this.runtimes.keys()]) await this.stop(id);
        this.logger.log(
          'Egress gateways are off; gateways are not supervised.',
        );
        return;
      }
      if (this.following) return;
      this.following = true;
      await this.superviseAll();
    });
  }

  /** Re-discovers every gateway's container by name and brings its network and adapter back. */
  private async superviseAll() {
    let gateways: EgressGateway[];
    try {
      gateways = await this.gateways.list();
    } catch (error) {
      this.following = false;
      this.logger.warn(
        `Could not load egress gateways: ${getErrorMessage(error)}`,
      );
      return;
    }
    for (const gateway of gateways) {
      this.supervise(gateway);
      const runtime = this.runtimes.get(gateway.id);
      if (runtime) this.requestReconcile(runtime, 0);
    }
    if (!this.swept) {
      this.swept = true;
      void this.sweepStale();
    }
  }

  private async removeStale() {
    let gateways: EgressGateway[];
    let networks: Awaited<
      ReturnType<DockerEgressNetworksPort['listEgressNetworks']>
    >;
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
    const kept = (gatewayId: string) =>
      this.held.has(gatewayId) ||
      this.heldDuringSweep.has(gatewayId) ||
      this.runtimes.get(gatewayId)?.exclusive;
    for (const network of networks) {
      const current = networkOf.get(network.gatewayId);
      if (current === network.name || kept(network.gatewayId)) continue;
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
      if (networkOf.has(gatewayId) || kept(gatewayId)) continue;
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

  private release(runtime: GatewayRuntime) {
    runtime.stopped = true;
    runtime.controller.abort(new Error('The egress gateway stopped.'));
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
    runtime.unwatch();
  }

  private onContainerEvent(
    runtime: GatewayRuntime,
    event: DockerContainerWatchEvent,
  ) {
    if (runtime.stopped) return;
    // Rebroid's own stop and start; it brings the gateway up when it is done.
    if (runtime.exclusive) return;
    if (event.type === 'resync') {
      this.requestReconcile(runtime, 0);
      return;
    }
    if (event.type === 'network') {
      // Only the egress network matters, and Rebroid's own attach is no news.
      if (event.networkName && event.networkName !== runtime.networkName)
        return;
      if (Date.now() - runtime.lastAttachAt < OWN_ATTACH_QUIET_MS) return;
    }
    if (event.type === 'container') {
      if (event.action === 'die' || event.action === 'destroy') {
        runtime.containerRunning = false;
        this.observe(runtime, {
          kind: 'container-stopped',
          reason: this.containerStoppedReason(runtime, 'stopped'),
        });
      }
      // A restarted or new container has a new network namespace.
      if (event.action !== 'create') runtime.restartAdapter = true;
      // A recreated or restarted container may have come up without the network.
      if (event.action === 'create' || event.action === 'start')
        this.armAutoAttach(runtime, event.containerId);
      // A started or new container has a fresh namespace and the VPN's own routes.
      if (event.action === 'start' || event.action === 'create')
        runtime.routeRestoreFailure = null;
    }
    this.requestReconcile(runtime, EVENT_DEBOUNCE_MS);
  }

  private requestReconcile(runtime: GatewayRuntime, delayMs: number) {
    if (runtime.stopped) return;
    clearTimeout(runtime.timer);
    runtime.timer = setTimeout(() => {
      runtime.timer = undefined;
      void this.runReconcile(runtime);
    }, delayMs);
    runtime.timer.unref?.();
  }

  /** Retries with exponential backoff, so a failing gateway does not keep Docker busy. */
  private retryLater(runtime: GatewayRuntime, delayMs = runtime.retryDelayMs) {
    this.requestReconcile(runtime, delayMs);
    runtime.retryDelayMs = Math.min(
      runtime.retryDelayMs * 2,
      EGRESS_RETRY_MAX_MS,
    );
  }

  private runReconcile(runtime: GatewayRuntime): Promise<void> {
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
    if (runtime.stopped) return Promise.resolve();
    if (runtime.reconciling) {
      runtime.reconcileAgain = true;
      return runtime.reconciling;
    }
    runtime.reconciling = (async () => {
      try {
        do {
          runtime.reconcileAgain = false;
          await this.reconcileOnce(runtime);
        } while (runtime.reconcileAgain && !runtime.stopped);
      } finally {
        runtime.reconciling = null;
      }
    })();
    return runtime.reconciling;
  }

  /**
   * Runs an operation on the gateway's container and network while no
   * bring-up runs, then brings the gateway up. Engine events from the
   * operation are ignored; the bring-up afterwards reads the result.
   */
  private async runExclusive<T>(
    id: string,
    operation: (runtime: GatewayRuntime) => Promise<T>,
  ): Promise<T> {
    const runtime = this.runtimes.get(id);
    if (!runtime) throw new EgressGatewayNotSupervisedError(id);
    while (runtime.reconciling)
      await runtime.reconciling.catch(() => undefined);
    if (runtime.stopped) throw new EgressGatewayNotSupervisedError(id);
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
    // The admin acts now: nothing re-attaches automatically after this attempt.
    this.disarmAutoAttach(runtime);
    // A slow attach or rebuild is measured from its own start, not the last bring-up's.
    runtime.reconcileStartedAt = Date.now();
    let result!: T;
    let failure: unknown = null;
    let failed = false;
    runtime.reconciling = (async () => {
      runtime.exclusive = true;
      try {
        result = await operation(runtime);
      } catch (error) {
        failed = true;
        failure = error;
      } finally {
        runtime.exclusive = false;
        runtime.reconciling = null;
      }
    })();
    await runtime.reconciling;
    // A reconcile requested meanwhile waited for this one.
    await this.runReconcile(runtime);
    if (failed) throw failure;
    return result;
  }

  private async requireGateway(runtime: GatewayRuntime) {
    const gateway = await this.gateways.findById(runtime.id);
    if (!gateway) throw new EgressGatewayNotSupervisedError(runtime.id);
    return gateway;
  }

  private async requireContainer(runtime: GatewayRuntime) {
    const gateway = await this.requireGateway(runtime);
    const container = await this.networks.findContainerByName(
      gateway.containerName,
    );
    if (!container)
      throw new EgressGatewayContainerMissingError(gateway.containerName);
    return { gateway, container };
  }

  /**
   * Attaches a running VPN container without restarting it: a short-lived
   * helper in its namespace splits the tunnel's routes that cover the egress
   * subnet, Docker connects the network, and the helper puts them back. A
   * failure to put them back keeps the gateway failed until the container
   * restarts.
   */
  private async splitAttach(
    runtime: GatewayRuntime,
    gateway: EgressGateway,
    containerId: string,
    network: DockerEgressNetwork,
  ) {
    this.step(
      runtime,
      `adjust ${gateway.containerName}'s routes to attach network ${network.name}`,
      `Adjusting ${gateway.containerName}'s tunnel routes for a moment to attach network ${network.name}.`,
    );
    const helper = (
      command: 'routes' | 'route-apply',
      env?: Record<string, string>,
    ) =>
      this.adapter.runRouteHelper({
        gatewayId: gateway.id,
        vpnContainerId: containerId,
        command,
        env,
      });
    runtime.lastAttachAt = Date.now();
    try {
      const result = await splitAttach(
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
              containerId,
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
      );
      runtime.routeRestoreFailure = null;
      runtime.restartAdapter = true;
      if (result.leftoversRemoved)
        this.logger.log(
          `Removed ${result.leftoversRemoved} temporary routes an interrupted attach left in ${gateway.containerName}.`,
        );
      return result;
    } catch (error) {
      if (error instanceof EgressRouteRestoreError) {
        runtime.routeRestoreFailure = error.message;
        this.logger.error(
          `Egress gateway ${gateway.name}: ${error.message} (${getErrorMessage(error.cause)})`,
        );
      }
      throw error;
    } finally {
      runtime.lastAttachAt = Date.now();
    }
  }

  private restartAttach(
    runtime: GatewayRuntime,
    gateway: EgressGateway,
    container: { id: string; running: boolean },
    target: { networkName: string; ipv4: string },
  ) {
    this.step(
      runtime,
      `restart ${gateway.containerName} to attach network ${target.networkName}`,
      `Restarting ${gateway.containerName} to attach network ${target.networkName}.`,
    );
    runtime.restartAdapter = true;
    runtime.lastAttachAt = Date.now();
    // Its start events are ignored while this runs: say here that the restart gave the namespace fresh routes.
    const restarted = () => {
      if (container.running) runtime.routeRestoreFailure = null;
    };
    return restartAttach(this.networks, {
      containerId: container.id,
      containerName: gateway.containerName,
      networkName: target.networkName,
      ipv4: target.ipv4,
      running: container.running,
    })
      .then(
        (result) => {
          restarted();
          return result;
        },
        (error: unknown) => {
          // Thrown only once the container was stopped, so its old namespace is gone.
          if (error instanceof EgressRestartAttachError) restarted();
          throw error;
        },
      )
      .finally(() => {
        runtime.lastAttachAt = Date.now();
      });
  }

  private restartSummary(result: RestartAttachResult) {
    const parts = [
      result.restarted.length
        ? `; restarted ${result.restarted.join(', ')}`
        : '',
      result.notRestarted.length
        ? `; could not restart ${result.notRestarted.map(({ name, reason }) => `${name} (${reason})`).join(', ')}`
        : '',
    ];
    return `${parts.join('')}.`;
  }

  /**
   * Re-attaches a recreated or restarted VPN container for a gateway that
   * keeps it attached: splits its tunnel routes for a moment and, only here,
   * falls back to restarting it with the network. Retries with backoff and
   * gives up after `EGRESS_AUTO_ATTACH_ATTEMPTS` tries until the container is
   * recreated or restarted again.
   */
  private async autoAttach(
    runtime: GatewayRuntime,
    gateway: EgressGateway,
    containerId: string,
    conflict: EgressRouteConflictError,
  ) {
    runtime.autoAttachAttempts += 1;
    runtime.exclusive = true;
    try {
      const { network } = await this.ensureNetwork(runtime, gateway);
      try {
        await this.splitAttach(runtime, gateway, containerId, network);
        this.logger.log(
          `Re-attached ${gateway.containerName} to network ${conflict.networkName} automatically, without a restart.`,
        );
      } catch (error) {
        if (!(error instanceof EgressRouteSplitError)) throw error;
        this.logger.warn(
          `Could not attach ${gateway.containerName} without a restart (${error.message}); restarting it.`,
        );
        const result = await this.restartAttach(
          runtime,
          gateway,
          { id: containerId, running: true },
          { networkName: conflict.networkName, ipv4: conflict.address },
        );
        this.logger.log(
          `Re-attached ${gateway.containerName} to network ${conflict.networkName} automatically, restarting it${this.restartSummary(result)}`,
        );
      }
      this.disarmAutoAttach(runtime);
      runtime.reconcileAgain = true;
    } catch (error) {
      if (runtime.stopped) return;
      if (error instanceof EgressRouteRestoreError) {
        // Restarting would hide the missing routes; the admin decides.
        runtime.autoAttachAttempts = EGRESS_AUTO_ATTACH_ATTEMPTS;
        this.observeRouteRestoreFailure(runtime);
        return;
      }
      const detail = dockerErrorDetail(error);
      this.logger.warn(
        `Egress gateway ${gateway.name} could not re-attach ${gateway.containerName} automatically: ${getErrorMessage(error)}`,
      );
      if (runtime.autoAttachAttempts >= EGRESS_AUTO_ATTACH_ATTEMPTS) {
        this.observe(runtime, {
          kind: 'failed',
          problem: 'route-conflict',
          reason: this.autoAttachGaveUpReason(gateway, detail),
        });
        this.requestReconcile(runtime, EGRESS_RETRY_MAX_MS);
      } else {
        this.observe(runtime, {
          kind: 'failed',
          problem: 'route-conflict',
          reason: `Could not re-attach ${gateway.containerName} to network ${conflict.networkName} automatically: ${detail} Rebroid tries again in ${retryIn(runtime.retryDelayMs)}.`,
        });
        this.retryLater(runtime);
      }
    } finally {
      runtime.exclusive = false;
    }
  }

  /** A recreate or restart of this container may re-attach it automatically, with fresh attempts. */
  private armAutoAttach(runtime: GatewayRuntime, containerId: string) {
    runtime.autoAttachFor = containerId;
    runtime.autoAttachAttempts = 0;
  }

  private disarmAutoAttach(runtime: GatewayRuntime) {
    runtime.autoAttachFor = null;
    runtime.autoAttachAttempts = 0;
  }

  private observeRouteRestoreFailure(runtime: GatewayRuntime) {
    if (!runtime.routeRestoreFailure) return;
    this.observe(runtime, {
      kind: 'failed',
      problem: 'routes-not-restored',
      reason: runtime.routeRestoreFailure,
    });
  }

  private autoAttachGaveUpReason(gateway: EgressGateway, detail: string) {
    return (
      `Rebroid stopped re-attaching ${gateway.containerName} automatically after ${EGRESS_AUTO_ATTACH_ATTEMPTS} failed attempts: ${detail} ` +
      `Use Attach for me to try again, or check the container's logs.`
    );
  }

  private async reconcileOnce(runtime: GatewayRuntime) {
    runtime.lastReconciledAt = Date.now();
    runtime.reconcileStartedAt = runtime.lastReconciledAt;
    // Until the container restarts, its tunnel may be incomplete: say so.
    if (runtime.routeRestoreFailure) {
      this.observeRouteRestoreFailure(runtime);
      return;
    }
    try {
      await this.bringUp(runtime);
    } catch (error) {
      if (runtime.stopped) return;
      if (error instanceof EgressRouteConflictError) {
        runtime.conflictContainerId = runtime.containerId;
        const gateway = await this.gateways
          .findById(runtime.id)
          .catch(() => null);
        if (runtime.stopped) return;
        if (
          gateway?.keepAttached &&
          runtime.containerId &&
          sameContainer(runtime.autoAttachFor, runtime.containerId)
        ) {
          if (runtime.autoAttachAttempts < EGRESS_AUTO_ATTACH_ATTEMPTS) {
            await this.autoAttach(runtime, gateway, runtime.containerId, error);
            return;
          }
          // Gave up: say so until the container changes or the admin attaches it.
          if (runtime.health.problem !== 'route-conflict')
            this.observe(runtime, {
              kind: 'failed',
              problem: 'route-conflict',
              reason: this.autoAttachGaveUpReason(
                gateway,
                'Docker refused the network while the tunnel was up.',
              ),
            });
          this.requestReconcile(runtime, EGRESS_RETRY_MAX_MS);
          return;
        }
        if (runtime.health.state !== 'setup-required')
          this.logger.warn(
            `Egress gateway ${runtime.id} needs setup: ${error.message}`,
          );
        this.observe(runtime, {
          kind: 'setup-required',
          problem: 'route-conflict',
          reason: routeConflictReason(runtime.containerName, error),
        });
        // Only a change to the container helps, and its events retry at once.
        this.requestReconcile(runtime, EGRESS_RETRY_MAX_MS);
        return;
      }
      this.logger.warn(
        `Egress gateway ${runtime.id} could not ${runtime.activity}: ${getErrorMessage(error)}`,
      );
      this.observe(runtime, {
        kind: 'failed',
        reason: `Could not ${runtime.activity}: ${dockerErrorDetail(error)} Rebroid tries again in ${retryIn(runtime.retryDelayMs)}.`,
      });
      this.retryLater(runtime);
    }
  }

  private step(runtime: GatewayRuntime, activity: string, progress: string) {
    if (runtime.stopped) throw new Error('The egress gateway stopped.');
    runtime.activity = activity;
    this.observe(runtime, { kind: 'progress', reason: progress });
  }

  private async bringUp(runtime: GatewayRuntime) {
    const { signal } = runtime.controller;
    const gateway = await this.gateways.findById(runtime.id);
    if (!gateway || runtime.stopped) return;
    this.step(
      runtime,
      `look up the VPN container ${gateway.containerName}`,
      `Looking up the VPN container ${gateway.containerName}.`,
    );
    const container = await this.networks.findContainerByName(
      gateway.containerName,
    );
    if (runtime.stopped) return;
    runtime.composeService = container?.composeService ?? null;
    runtime.composeNetworks = container?.composeNetworks ?? [];
    if (!container?.running) {
      runtime.containerRunning = false;
      runtime.restartAdapter = true;
      if (container) await this.attachStopped(runtime, gateway, container.id);
      if (runtime.stopped) return;
      this.observe(runtime, {
        kind: 'container-stopped',
        reason: this.containerStoppedReason(
          runtime,
          container ? container.state : 'missing',
        ),
      });
      return;
    }
    runtime.containerRunning = true;
    runtime.containerId = container.id;
    if (container.id !== gateway.lastContainerId) {
      // Recreated while Rebroid was not watching, such as during its own restart.
      if (gateway.lastContainerId) this.armAutoAttach(runtime, container.id);
      await this.recordContainer(gateway, container.id);
      runtime.restartAdapter = true;
    }

    const { network, created } = await this.ensureNetwork(runtime, gateway);
    let reapply = created || runtime.reapplyRoutes;
    const bridge =
      network.bridgeInterface ??
      this.networks.egressBridgeName(gateway.routeTableSlot);
    if (runtime.bridgeInterface !== null && runtime.bridgeInterface !== bridge)
      reapply = true;
    runtime.bridgeInterface = bridge;

    this.step(
      runtime,
      `attach ${gateway.containerName} to network ${network.name}`,
      `Attaching ${gateway.containerName} to network ${network.name}.`,
    );
    runtime.lastAttachAt = Date.now();
    const interfaces = await this.networks.attachContainer(
      container.id,
      network.name,
      network.vpnContainerIp,
    );
    runtime.lastAttachAt = Date.now();
    this.disarmAutoAttach(runtime);
    const egress = interfaces.find((item) => item.networkName === network.name);
    if (!egress)
      throw new Error(
        `${gateway.containerName} has no interface on ${network.name}.`,
      );
    // A compose file may attach the container with another address.
    const gatewayIp = egress.ip ?? network.vpnContainerIp;
    if (gatewayIp !== gateway.gatewayIp) {
      await this.gateways.update(gateway.id, { gatewayIp });
      reapply = true;
    }
    const request: Omit<DockerEgressAdapterRequest, 'signal'> = {
      gatewayId: gateway.id,
      vpnContainerId: container.id,
      egressMac: egress.mac,
      egressSubnet: network.subnet,
      egressHostIp: network.hostIp,
      dockerMacs: interfaces.map((item) => item.mac).sort(),
    };
    const signature = JSON.stringify(request);

    this.step(
      runtime,
      'check the egress adapter',
      'Checking the egress adapter.',
    );
    const current = await this.adapter.readHealth(gateway.id, { signal });
    if (this.adapterReusable(runtime, current, container.id, signature)) {
      runtime.adapterSignature = signature;
      this.observeAdapter(runtime, current);
    } else {
      this.step(
        runtime,
        'start the egress adapter',
        'Starting the egress adapter. The first start pulls its image, which can take a few minutes.',
      );
      await this.adapter.runAdapter({ ...request, signal });
      runtime.adapterSignature = signature;
      runtime.adapterStartedAt = Date.now();
      runtime.restartAdapter = false;
      this.observe(runtime, { kind: 'adapter-started' });
    }

    if (reapply) {
      await this.reapplyRoutes(gateway.id);
      runtime.reapplyRoutes = false;
    }
  }

  private async ensureNetwork(runtime: GatewayRuntime, gateway: EgressGateway) {
    this.step(
      runtime,
      `inspect network ${gateway.egressNetworkName}`,
      `Checking network ${gateway.egressNetworkName}.`,
    );
    const existing = await this.networks.inspectEgressNetwork(
      gateway.egressNetworkName,
    );
    if (existing) return { network: existing, created: false };
    this.step(
      runtime,
      `create network ${gateway.egressNetworkName}`,
      `Creating network ${gateway.egressNetworkName}.`,
    );
    const network: DockerEgressNetwork =
      await this.networks.createEgressNetwork({
        gatewayId: gateway.id,
        networkName: gateway.egressNetworkName,
        bridgeName: this.networks.egressBridgeName(gateway.routeTableSlot),
      });
    return { network, created: true };
  }

  /**
   * Attaches a stopped VPN container, so its egress interface exists when it
   * starts, before a tunnel adds routes that would make Docker refuse it.
   */
  private async attachStopped(
    runtime: GatewayRuntime,
    gateway: EgressGateway,
    containerId: string,
  ) {
    try {
      const { network } = await this.ensureNetwork(runtime, gateway);
      if (runtime.stopped) return;
      runtime.lastAttachAt = Date.now();
      await this.networks.attachContainer(
        containerId,
        network.name,
        network.vpnContainerIp,
      );
      runtime.lastAttachAt = Date.now();
    } catch (error) {
      this.logger.debug(
        `Could not attach stopped container ${gateway.containerName} to its egress network: ${getErrorMessage(error)}`,
      );
    }
  }

  private containerStoppedReason(runtime: GatewayRuntime, state: string) {
    if (state === 'missing')
      return `No container named ${runtime.containerName} exists. Start it, or edit this gateway to choose another container. Devices on this gateway have no internet meanwhile.`;
    return `The VPN container ${runtime.containerName} is not running (${state}). Start it; Rebroid attaches it and starts the egress adapter when it runs. Devices on this gateway have no internet meanwhile.`;
  }

  private adapterReusable(
    runtime: GatewayRuntime,
    current: DockerEgressAdapterHealth,
    containerId: string,
    signature: string,
  ) {
    return (
      current.state === 'running' &&
      sameContainer(current.vpnContainerId, containerId) &&
      !runtime.restartAdapter &&
      (runtime.adapterSignature === signature ||
        // After an orchestrator restart, only a healthy adapter is known to share the current namespace.
        (runtime.adapterSignature === null &&
          isEgressAdapterHealthy(current, Date.now())))
    );
  }

  private async recordContainer(gateway: EgressGateway, containerId: string) {
    await this.gateways.update(gateway.id, { lastContainerId: containerId });
    const previousContainerId = gateway.lastContainerId;
    // A restored or new gateway has no previous container: nothing was replaced.
    if (!previousContainerId) return;
    void this.events.containerReplaced({
      gatewayId: gateway.id,
      gatewayName: gateway.name,
      previousContainerId,
      containerId,
      at: new Date().toISOString(),
    });
  }

  private async reapplyRoutes(gatewayId: string) {
    for (const reapply of this.reappliers) {
      try {
        await reapply(gatewayId);
      } catch (error) {
        this.logger.warn(
          `Could not re-apply the routes of egress gateway ${gatewayId}: ${getErrorMessage(error)}`,
        );
      }
    }
  }

  private observeAdapter(
    runtime: GatewayRuntime,
    health: DockerEgressAdapterHealth,
  ) {
    const now = Date.now();
    const healthy = isEgressAdapterHealthy(health, now);
    this.observe(runtime, {
      kind: 'adapter',
      healthy,
      reason: healthy ? undefined : unhealthyAdapterReason(health, now),
    });
  }

  private observe(
    runtime: GatewayRuntime,
    observation: EgressGatewayObservation,
  ) {
    const previous = runtime.health.state;
    runtime.health = observeEgressGateway(
      runtime.health,
      observation,
      Date.now(),
    );
    if (runtime.health.state === 'connected')
      runtime.retryDelayMs = EGRESS_RETRY_MIN_MS;
    if (runtime.health.state !== previous) {
      this.logger.log(
        `Egress gateway ${runtime.id} is ${runtime.health.state} (was ${previous})${runtime.health.reason ? `: ${runtime.health.reason}` : '.'}`,
      );
    }
  }

  private pollAll() {
    for (const runtime of this.runtimes.values()) void this.poll(runtime);
  }

  private async poll(runtime: GatewayRuntime) {
    if (runtime.stopped || runtime.polling) return;
    // Held failed until the container restarts; see `routeRestoreFailure`.
    if (runtime.routeRestoreFailure) return;
    const now = Date.now();
    if (runtime.reconciling) {
      const busyMs = now - runtime.reconcileStartedAt;
      if (busyMs >= SLOW_RECONCILE_MS)
        this.observe(runtime, {
          kind: 'progress',
          reason: `Waiting for Docker to ${runtime.activity}: no answer after ${seconds(busyMs)}. Docker may be busy or stuck; Diagnostics lists slow Docker operations.`,
        });
      return;
    }
    // A retry or an event's reconcile is already scheduled: keep its backoff.
    if (runtime.timer) return;
    if (now - runtime.lastReconciledAt >= FULL_RECONCILE_MS) {
      this.requestReconcile(runtime, 0);
      return;
    }
    if (runtime.containerRunning !== true) return;
    runtime.polling = true;
    try {
      const health = await this.adapter.readHealth(runtime.id, {
        signal: runtime.controller.signal,
      });
      if (runtime.stopped || runtime.reconciling || runtime.timer) return;
      if (health.state !== 'running') {
        // It exited or was removed: say why and start it again with backoff.
        runtime.restartAdapter = true;
        this.observe(runtime, {
          kind: 'failed',
          reason: `${adapterStoppedReason(health)} Rebroid starts it again in ${retryIn(runtime.retryDelayMs)}.`,
        });
        this.retryLater(runtime);
        return;
      }
      if (!sameContainer(health.vpnContainerId, runtime.containerId)) {
        this.requestReconcile(runtime, 0);
        return;
      }
      this.observeAdapter(runtime, health);
      if (
        runtime.health.state === 'tunnel-down' &&
        Date.now() - (runtime.adapterStartedAt ?? 0) >= ADAPTER_RESTART_AFTER_MS
      ) {
        runtime.restartAdapter = true;
        this.requestReconcile(runtime, 0);
      }
    } catch (error) {
      this.logger.debug(
        `Could not read the adapter health of egress gateway ${runtime.id}: ${getErrorMessage(error)}`,
      );
    } finally {
      runtime.polling = false;
    }
  }
}
