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
const MAX_REASON_DETAIL = 300;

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

const errorDetail = (error: unknown) => {
  const message = getErrorMessage(error)
    .replace(/^\(HTTP code \d+\)\s*(server error|unexpected)?\s*-?\s*/i, '')
    .trim();
  const detail =
    message.length > MAX_REASON_DETAIL
      ? `${message.slice(0, MAX_REASON_DETAIL)}…`
      : message;
  return /[.!?…]$/.test(detail) ? detail : `${detail}.`;
};

const routeConflictReason = (
  containerName: string,
  error: EgressRouteConflictError,
) => {
  const routes = error.route
    ? `the tunnel's route ${error.route} covers`
    : "the tunnel's routes cover";
  return (
    `Docker cannot attach network ${error.networkName} to ${containerName} while its VPN tunnel is up: ${routes} every address. ` +
    `Declare ${error.networkName} as an external network in ${containerName}'s compose file and recreate the container, ` +
    `or stop ${containerName}, wait until this gateway shows Container stopped, and start it again: Rebroid attaches the network while the container is stopped.`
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
      };
    }
    return {
      state: runtime.health.state,
      reason: runtime.health.reason,
      problem: runtime.health.problem,
      composeService: runtime.composeService,
    };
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
      void this.removeOrphans(new Set(gateways.map(({ id }) => id)));
    }
  }

  /**
   * Removes egress networks and adapters whose gateway is gone, such as those
   * a delete left behind when Docker did not answer before Rebroid stopped.
   */
  private async removeOrphans(known: Set<string>) {
    try {
      const [networkIds, adapterIds] = await Promise.all([
        this.networks.listEgressNetworkGatewayIds(),
        this.adapter.listAdapterGatewayIds(),
      ]);
      const orphans = [...new Set([...networkIds, ...adapterIds])].filter(
        (id) => !known.has(id),
      );
      for (const id of orphans) {
        if (this.runtimes.has(id)) continue;
        await this.adapter.removeAdapter(id);
        await this.networks.removeEgressNetwork(
          this.networks.egressNetworkName(id),
          id,
        );
        this.logger.log(
          `Removed the egress network and adapter of deleted egress gateway ${id}.`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Could not remove the leftovers of deleted egress gateways: ${getErrorMessage(error)}`,
      );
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

  private async reconcileOnce(runtime: GatewayRuntime) {
    runtime.lastReconciledAt = Date.now();
    runtime.reconcileStartedAt = runtime.lastReconciledAt;
    try {
      await this.bringUp(runtime);
    } catch (error) {
      if (runtime.stopped) return;
      if (error instanceof EgressRouteConflictError) {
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
        reason: `Could not ${runtime.activity}: ${errorDetail(error)} Rebroid tries again in ${retryIn(runtime.retryDelayMs)}.`,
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
      await this.recordContainer(gateway, container.id);
      runtime.restartAdapter = true;
    }

    const { network, created } = await this.ensureNetwork(runtime, gateway);
    let reapply = created;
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

    if (reapply) await this.reapplyRoutes(gateway.id);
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
