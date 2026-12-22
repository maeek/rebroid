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
import { EgressGatewayNotSupervisedError } from '../utils/egress-attach-errors';
import { dockerErrorDetail } from '../utils/egress-error-detail';
import {
  initialEgressGatewayHealth,
  isEgressAdapterHealthy,
  observeEgressGateway,
  unhealthyAdapterReason,
  type EgressGatewayHealth,
  type EgressGatewayObservation,
} from '../utils/egress-gateway-health';
import { EgressRouteRestoreError } from '../utils/egress-split-attach';
import {
  EgressGatewayAttachService,
  type EgressAttachOutcome,
  type EgressAttachRuntime,
} from './egress-gateway-attach.service';
import { EgressGatewayDevicesService } from './egress-gateway-devices.service';
import { EgressGatewayEventsService } from './egress-gateway-events.service';
import { EgressGatewaySweeperService } from './egress-gateway-sweeper.service';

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

/** What the supervision of one gateway is doing; one thing at a time. */
type GatewayWork =
  | { kind: 'idle' }
  /**
   * Bringing the gateway up. `again` runs one more bring-up when this one
   * ends; `ownChanges` is set while it re-attaches the container itself, so
   * the container's engine events are its own.
   */
  | {
      kind: 'reconcile';
      done: Promise<void>;
      startedAt: number;
      again: boolean;
      ownChanges: boolean;
    }
  /** An attach or rebuild the admin asked for, whose engine events are its own; a bring-up follows it. */
  | { kind: 'operation'; done: Promise<void>; startedAt: number }
  /** No longer supervised: nothing new starts, and what runs stops at its next step. */
  | { kind: 'stopped' };

type BusyWork = Extract<GatewayWork, { kind: 'reconcile' | 'operation' }>;

interface GatewayRuntime {
  readonly id: string;
  readonly containerName: string;
  readonly networkName: string;
  health: EgressGatewayHealth;
  unwatch: () => void;
  work: GatewayWork;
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
  /** What the bring-up is doing, as `Could not <activity>` would read. */
  activity: string;
  lastAttachAt: number;
  retryDelayMs: number;
  timer?: ReturnType<typeof setTimeout>;
  polling: boolean;
}

const isBusy = (work: GatewayWork): work is BusyWork =>
  work.kind === 'reconcile' || work.kind === 'operation';

const isStopped = (runtime: GatewayRuntime) => runtime.work.kind === 'stopped';

/** Rebroid itself is stopping, starting or attaching the VPN container: its events are no news. */
const ownsContainerEvents = ({ work }: GatewayRuntime) =>
  work.kind === 'operation' || (work.kind === 'reconcile' && work.ownChanges);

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
 * Attaches and rebuilds the admin asks for run here one at a time with the
 * bring-up, through `EgressGatewayAttachService`. While egress gateways are
 * off it leaves the engine alone: no device can be routed then.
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
    private readonly attacher: EgressGatewayAttachService,
    private readonly sweeper: EgressGatewaySweeperService,
    private readonly devices: EgressGatewayDevicesService,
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
      work: { kind: 'idle' },
      controller: new AbortController(),
      containerRunning: null,
      containerId: null,
      composeService: null,
      composeNetworks: [],
      conflictContainerId: null,
      autoAttachFor: null,
      autoAttachAttempts: 0,
      reapplyRoutes: false,
      routeRestoreFailure: null,
      adapterSignature: null,
      adapterStartedAt: null,
      restartAdapter: false,
      bridgeInterface: null,
      lastReconciledAt: 0,
      activity: `look up the VPN container ${gateway.containerName}`,
      lastAttachAt: 0,
      retryDelayMs: EGRESS_RETRY_MIN_MS,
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
    const busy = isBusy(runtime.work) ? runtime.work.done : Promise.resolve();
    this.runtimes.delete(id);
    this.release(runtime);
    if (runtime.health.state !== this.state(id)) this.devices.routeChanged(id);
    if (!this.runtimes.size) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    const idle = busy.catch(() => undefined);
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

  /** See `EgressGatewayAttachService.attach`; then brings the gateway up. */
  attach(id: string, options: { restart: boolean }) {
    return this.runExclusive(id, (runtime) =>
      this.attacher.attach(runtime, options),
    );
  }

  /** See `EgressGatewayAttachService.rebuild`; then brings the gateway up. */
  rebuild(id: string, allowRestart: boolean) {
    return this.runExclusive(id, (runtime) =>
      this.attacher.rebuild(runtime, allowRestart),
    );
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
      void this.sweeper.sweep();
    }
  }

  private release(runtime: GatewayRuntime) {
    runtime.work = { kind: 'stopped' };
    runtime.controller.abort(new Error('The egress gateway stopped.'));
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
    runtime.unwatch();
  }

  private onContainerEvent(
    runtime: GatewayRuntime,
    event: DockerContainerWatchEvent,
  ) {
    if (isStopped(runtime)) return;
    // Rebroid's own stop and start; it brings the gateway up when it is done.
    if (ownsContainerEvents(runtime)) return;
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
      if (event.action === 'create' || event.action === 'start') {
        // It may have come up without the network.
        this.armAutoAttach(runtime, event.containerId);
        // Its fresh namespace has the VPN's own routes.
        runtime.routeRestoreFailure = null;
      }
    }
    this.requestReconcile(runtime, EVENT_DEBOUNCE_MS);
  }

  private requestReconcile(runtime: GatewayRuntime, delayMs: number) {
    if (isStopped(runtime)) return;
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
    const current = runtime.work;
    if (current.kind === 'stopped') return Promise.resolve();
    if (current.kind === 'reconcile') {
      current.again = true;
      return current.done;
    }
    // An attach or rebuild brings the gateway up when it ends.
    if (current.kind === 'operation') return current.done;
    const work: Extract<GatewayWork, { kind: 'reconcile' }> = {
      kind: 'reconcile',
      done: Promise.resolve(),
      startedAt: Date.now(),
      again: false,
      ownChanges: false,
    };
    runtime.work = work;
    work.done = (async () => {
      try {
        do {
          work.again = false;
          work.startedAt = Date.now();
          await this.reconcileOnce(runtime);
        } while (work.again && !isStopped(runtime));
      } finally {
        if (runtime.work === work) runtime.work = { kind: 'idle' };
      }
    })();
    return work.done;
  }

  /**
   * Runs an attach or rebuild while no bring-up runs, then brings the gateway
   * up. Engine events from the operation are ignored; the bring-up afterwards
   * reads the result. No automatic re-attach follows it, and the gateway's
   * Docker resources are kept from the stale sweep meanwhile.
   */
  private async runExclusive(
    id: string,
    operation: (runtime: EgressAttachRuntime) => Promise<EgressAttachOutcome>,
  ): Promise<EgressAttachOutcome> {
    const runtime = this.runtimes.get(id);
    if (!runtime) throw new EgressGatewayNotSupervisedError(id);
    while (isBusy(runtime.work)) await runtime.work.done.catch(() => undefined);
    if (isStopped(runtime)) throw new EgressGatewayNotSupervisedError(id);
    clearTimeout(runtime.timer);
    runtime.timer = undefined;
    // The admin acts now: nothing re-attaches automatically after this attempt.
    this.disarmAutoAttach(runtime);
    const work: Extract<GatewayWork, { kind: 'operation' }> = {
      kind: 'operation',
      done: Promise.resolve(),
      // A slow attach or rebuild is measured from its own start, not the last bring-up's.
      startedAt: Date.now(),
    };
    runtime.work = work;
    const release = this.sweeper.hold(id);
    let outcome: { value: EgressAttachOutcome } | { error: unknown };
    work.done = (async () => {
      try {
        outcome = { value: await operation(this.attachRuntime(runtime)) };
      } catch (error) {
        outcome = { error };
      } finally {
        release();
        if (runtime.work === work) runtime.work = { kind: 'idle' };
      }
    })();
    await work.done;
    await this.runReconcile(runtime);
    const settled = outcome!;
    if ('error' in settled) throw settled.error;
    return settled.value;
  }

  /** The gateway's runtime as an attach sees and reports to it. */
  private attachRuntime(runtime: GatewayRuntime): EgressAttachRuntime {
    return {
      id: runtime.id,
      step: (activity, progress) => this.step(runtime, activity, progress),
      ownAttach: async (work) => {
        runtime.lastAttachAt = Date.now();
        try {
          return await work();
        } finally {
          runtime.lastAttachAt = Date.now();
        }
      },
      networkCreated: () => {
        runtime.reapplyRoutes = true;
      },
      routeConflict: (containerId) => {
        runtime.conflictContainerId = containerId;
      },
      adapterReplaced: ({ removed } = { removed: false }) => {
        runtime.restartAdapter = true;
        if (removed) runtime.adapterSignature = null;
      },
      routeRestoreFailure: (reason) => {
        runtime.routeRestoreFailure = reason;
      },
    };
  }

  /**
   * Re-attaches a recreated or restarted VPN container for a gateway that
   * keeps it attached, with backoff, and gives up after
   * `EGRESS_AUTO_ATTACH_ATTEMPTS` tries until the container is recreated or
   * restarted again. Runs within a bring-up.
   */
  private async autoAttach(
    runtime: GatewayRuntime,
    gateway: EgressGateway,
    containerId: string,
  ) {
    runtime.autoAttachAttempts += 1;
    const work = runtime.work;
    if (work.kind === 'reconcile') work.ownChanges = true;
    const release = this.sweeper.hold(runtime.id);
    try {
      await this.attacher.autoAttach(
        this.attachRuntime(runtime),
        gateway,
        containerId,
      );
      this.disarmAutoAttach(runtime);
      if (work.kind === 'reconcile') work.again = true;
    } catch (error) {
      if (isStopped(runtime)) return;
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
          reason: `Could not re-attach ${gateway.containerName} to network ${gateway.egressNetworkName} automatically: ${detail} Rebroid tries again in ${retryIn(runtime.retryDelayMs)}.`,
        });
        this.retryLater(runtime);
      }
    } finally {
      if (work.kind === 'reconcile') work.ownChanges = false;
      release();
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
    // Until the container restarts, its tunnel may be incomplete: say so.
    if (runtime.routeRestoreFailure) {
      this.observeRouteRestoreFailure(runtime);
      return;
    }
    try {
      await this.bringUp(runtime);
    } catch (error) {
      if (isStopped(runtime)) return;
      if (error instanceof EgressRouteConflictError) {
        await this.onRouteConflict(runtime, error);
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

  /** Docker refused the network: re-attach a recreated container that is kept attached, or ask for setup. */
  private async onRouteConflict(
    runtime: GatewayRuntime,
    error: EgressRouteConflictError,
  ) {
    runtime.conflictContainerId = runtime.containerId;
    const gateway = await this.gateways.findById(runtime.id).catch(() => null);
    if (isStopped(runtime)) return;
    if (
      gateway?.keepAttached &&
      runtime.containerId &&
      sameContainer(runtime.autoAttachFor, runtime.containerId)
    ) {
      if (runtime.autoAttachAttempts < EGRESS_AUTO_ATTACH_ATTEMPTS) {
        await this.autoAttach(runtime, gateway, runtime.containerId);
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
  }

  private step(runtime: GatewayRuntime, activity: string, progress: string) {
    if (isStopped(runtime)) throw new Error('The egress gateway stopped.');
    runtime.activity = activity;
    this.observe(runtime, { kind: 'progress', reason: progress });
  }

  private async bringUp(runtime: GatewayRuntime) {
    const { signal } = runtime.controller;
    const gateway = await this.gateways.findById(runtime.id);
    if (!gateway || isStopped(runtime)) return;
    this.step(
      runtime,
      `look up the VPN container ${gateway.containerName}`,
      `Looking up the VPN container ${gateway.containerName}.`,
    );
    const container = await this.networks.findContainerByName(
      gateway.containerName,
    );
    if (isStopped(runtime)) return;
    runtime.composeService = container?.composeService ?? null;
    runtime.composeNetworks = container?.composeNetworks ?? [];
    if (!container?.running) {
      runtime.containerRunning = false;
      runtime.restartAdapter = true;
      if (container) await this.attachStopped(runtime, gateway, container.id);
      if (isStopped(runtime)) return;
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

    const attach = this.attachRuntime(runtime);
    const { network } = await this.attacher.ensureNetwork(attach, gateway);
    let reapply = runtime.reapplyRoutes;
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
    const interfaces = await attach.ownAttach(() =>
      this.networks.attachContainer(
        container.id,
        network.name,
        network.vpnContainerIp,
      ),
    );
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
      const attach = this.attachRuntime(runtime);
      const { network } = await this.attacher.ensureNetwork(attach, gateway);
      if (isStopped(runtime)) return;
      await attach.ownAttach(() =>
        this.networks.attachContainer(
          containerId,
          network.name,
          network.vpnContainerIp,
        ),
      );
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
      this.devices.routeChanged(runtime.id);
    }
  }

  private pollAll() {
    for (const runtime of this.runtimes.values()) void this.poll(runtime);
  }

  private async poll(runtime: GatewayRuntime) {
    if (isStopped(runtime) || runtime.polling) return;
    // Held failed until the container restarts; see `routeRestoreFailure`.
    if (runtime.routeRestoreFailure) return;
    const now = Date.now();
    if (isBusy(runtime.work)) {
      const busyMs = now - runtime.work.startedAt;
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
      if (isStopped(runtime) || isBusy(runtime.work) || runtime.timer) return;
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
