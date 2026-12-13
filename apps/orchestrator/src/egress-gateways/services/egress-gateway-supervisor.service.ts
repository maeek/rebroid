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
  type DockerContainerWatchEvent,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  EgressGatewayState,
  EgressRouteReapplier,
} from '../contracts/egress-gateways.port';
import type { EgressGateway } from '../persistence/egress-gateway.entity';
import { EgressGatewaysRepository } from '../persistence/egress-gateways.repository';
import {
  initialEgressGatewayHealth,
  isEgressAdapterHealthy,
  observeEgressGateway,
  type EgressGatewayHealth,
  type EgressGatewayObservation,
} from '../utils/egress-gateway-health';
import { EgressGatewayEventsService } from './egress-gateway-events.service';

/** How often each gateway's adapter health is read. */
export const EGRESS_HEALTH_POLL_MS = 5_000;
/** Re-checks the container, network and adapter even without engine events. */
const FULL_RECONCILE_MS = 60_000;
/** Coalesces the burst of events a container recreate produces. */
const EVENT_DEBOUNCE_MS = 1_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 5 * 60_000;
/** A gateway down this long gets a fresh adapter, in case its namespace went stale. */
const ADAPTER_RESTART_AFTER_MS = 5 * 60_000;

interface GatewayRuntime {
  readonly id: string;
  readonly containerName: string;
  health: EgressGatewayHealth;
  unwatch: () => void;
  stopped: boolean;
  /** Last known VPN container state; null until first checked. */
  containerRunning: boolean | null;
  containerId: string | null;
  /** The adapter's settings when this process last started it. */
  adapterSignature: string | null;
  adapterStartedAt: number | null;
  /** The VPN container restarted or was replaced: its namespace changed. */
  restartAdapter: boolean;
  bridgeInterface: string | null;
  lastReconciledAt: number;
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

/**
 * Keeps each gateway's VPN container attached to its egress network with an
 * adapter in its namespace, follows engine events for the container by name,
 * and tracks the gateway's state from the adapter's health. While egress
 * gateways are off it leaves the engine alone: no device can be routed then.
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
  supervise(gateway: Pick<EgressGateway, 'id' | 'containerName'>) {
    if (
      this.destroyed ||
      !this.featureEnabled() ||
      this.runtimes.has(gateway.id)
    )
      return;
    const runtime: GatewayRuntime = {
      id: gateway.id,
      containerName: gateway.containerName,
      health: initialEgressGatewayHealth(),
      unwatch: () => undefined,
      stopped: false,
      containerRunning: null,
      containerId: null,
      adapterSignature: null,
      adapterStartedAt: null,
      restartAdapter: false,
      bridgeInterface: null,
      lastReconciledAt: 0,
      retryDelayMs: RETRY_MIN_MS,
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

  /** Stops supervising and waits for any change in progress, so cleanup does not race it. */
  async stop(id: string) {
    const runtime = this.runtimes.get(id);
    if (!runtime) return;
    this.runtimes.delete(id);
    this.release(runtime);
    await runtime.reconciling?.catch(() => undefined);
    if (!this.runtimes.size) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  state(id: string): EgressGatewayState {
    return this.runtimes.get(id)?.health.state ?? 'reconnecting';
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
  }

  private release(runtime: GatewayRuntime) {
    runtime.stopped = true;
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
    runtime.unwatch();
  }

  private onContainerEvent(
    runtime: GatewayRuntime,
    event: DockerContainerWatchEvent,
  ) {
    if (runtime.stopped) return;
    if (event.type === 'resync') {
      this.requestReconcile(runtime, 0);
      return;
    }
    if (event.type === 'container') {
      if (event.action === 'die' || event.action === 'destroy') {
        runtime.containerRunning = false;
        this.observe(runtime, { kind: 'container-stopped' });
      }
      // A restarted or new container has a new network namespace.
      if (event.action !== 'create') runtime.restartAdapter = true;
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

  private runReconcile(runtime: GatewayRuntime): Promise<void> {
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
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

  private async reconcileOnce(runtime: GatewayRuntime) {
    runtime.lastReconciledAt = Date.now();
    try {
      await this.bringUp(runtime);
      runtime.retryDelayMs = RETRY_MIN_MS;
    } catch (error) {
      if (runtime.stopped) return;
      this.logger.warn(
        `Egress gateway ${runtime.id} could not be brought up: ${getErrorMessage(error)}`,
      );
      if (runtime.containerRunning !== false)
        this.observe(runtime, { kind: 'adapter-failed' });
      this.requestReconcile(runtime, runtime.retryDelayMs);
      runtime.retryDelayMs = Math.min(runtime.retryDelayMs * 2, RETRY_MAX_MS);
    }
  }

  private async bringUp(runtime: GatewayRuntime) {
    const gateway = await this.gateways.findById(runtime.id);
    if (!gateway || runtime.stopped) return;
    const container = await this.networks.findContainerByName(
      gateway.containerName,
    );
    if (runtime.stopped) return;
    if (!container?.running) {
      runtime.containerRunning = false;
      runtime.restartAdapter = true;
      this.observe(runtime, { kind: 'container-stopped' });
      return;
    }
    runtime.containerRunning = true;
    runtime.containerId = container.id;
    if (container.id !== gateway.lastContainerId) {
      await this.recordContainer(gateway, container.id);
      runtime.restartAdapter = true;
    }

    const existing = await this.networks.inspectEgressNetwork(
      gateway.egressNetworkName,
    );
    const network =
      existing ??
      (await this.networks.createEgressNetwork({
        gatewayId: gateway.id,
        networkName: gateway.egressNetworkName,
        bridgeName: this.networks.egressBridgeName(gateway.routeTableSlot),
      }));
    let reapply = !existing;
    if (network.vpnContainerIp !== gateway.gatewayIp) {
      await this.gateways.update(gateway.id, {
        gatewayIp: network.vpnContainerIp,
      });
      reapply = true;
    }
    const bridge =
      network.bridgeInterface ??
      this.networks.egressBridgeName(gateway.routeTableSlot);
    if (runtime.bridgeInterface !== null && runtime.bridgeInterface !== bridge)
      reapply = true;
    runtime.bridgeInterface = bridge;

    await this.networks.attachContainer(
      container.id,
      network.name,
      network.vpnContainerIp,
    );
    const interfaces = await this.networks.getContainerInterfaces(container.id);
    const egress = interfaces.find((item) => item.networkName === network.name);
    if (!egress)
      throw new Error(
        `Container ${gateway.containerName} is not attached to its egress network.`,
      );
    const request: Omit<DockerEgressAdapterRequest, 'signal'> = {
      gatewayId: gateway.id,
      vpnContainerId: container.id,
      egressMac: egress.mac,
      egressSubnet: network.subnet,
      egressHostIp: network.hostIp,
      dockerMacs: interfaces.map((item) => item.mac).sort(),
    };
    const signature = JSON.stringify(request);
    if (runtime.stopped) return;

    const current = await this.adapter.readHealth(gateway.id);
    if (this.adapterReusable(runtime, current, container.id, signature)) {
      runtime.adapterSignature = signature;
      this.observe(runtime, {
        kind: 'adapter',
        healthy: isEgressAdapterHealthy(current, Date.now()),
      });
    } else {
      if (runtime.stopped) return;
      await this.adapter.runAdapter(request);
      runtime.adapterSignature = signature;
      runtime.adapterStartedAt = Date.now();
      runtime.restartAdapter = false;
      this.observe(runtime, { kind: 'adapter-started' });
    }

    if (reapply) await this.reapplyRoutes(gateway.id);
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
    if (runtime.health.state !== previous) {
      this.logger.log(
        `Egress gateway ${runtime.id} is ${runtime.health.state} (was ${previous}).`,
      );
    }
  }

  private pollAll() {
    for (const runtime of this.runtimes.values()) void this.poll(runtime);
  }

  private async poll(runtime: GatewayRuntime) {
    if (runtime.stopped || runtime.reconciling || runtime.polling) return;
    const now = Date.now();
    if (now - runtime.lastReconciledAt >= FULL_RECONCILE_MS) {
      this.requestReconcile(runtime, 0);
      return;
    }
    if (runtime.containerRunning !== true) return;
    runtime.polling = true;
    try {
      const health = await this.adapter.readHealth(runtime.id);
      if (runtime.stopped || runtime.reconciling) return;
      if (
        health.state !== 'running' ||
        !sameContainer(health.vpnContainerId, runtime.containerId)
      ) {
        this.requestReconcile(runtime, 0);
        return;
      }
      this.observe(runtime, {
        kind: 'adapter',
        healthy: isEgressAdapterHealthy(health, Date.now()),
      });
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
