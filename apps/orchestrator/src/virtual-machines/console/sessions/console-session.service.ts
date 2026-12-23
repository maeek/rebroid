import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WebSocket } from '@fastify/websocket';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserCredentials } from '../../../browser-access/browser-credentials';
import { errorBody } from '../../../common/errors/error-body';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  LibvirtAdapterError,
  type MachineRef,
  LIBVIRT_CONSOLE,
  type LibvirtConsolePort,
  type MachineConsoleInfo,
  LIBVIRT_INVENTORY_EVENTS,
  type InventoryChange,
  type LibvirtInventoryEventsPort,
} from '@rebroid/libvirt-adapter/contracts';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../../libvirt/contracts/libvirt-hosts.port';
import { MachineActivityRecorder } from '../../activity/machine-activity.recorder';
import { ConsoleAutomationState } from '../automation/console-automation-state';
import { InventoryReadModel } from '../../inventory/inventory-read-model.service';
import type { InventoryReadEvent } from '../../inventory/inventory-read-types';
import type { Caller } from '../../scope/caller';
import {
  ConsoleAuthorizationClient,
  type ConsoleAuthorization,
  type ConsoleIdentity,
} from './console-authorization.client';
import { closeCodeOf, type ConsoleCloseReason } from './console-close-reasons';
import type { ConsoleRunWatch } from './console-run-watch';
import { ConsoleMetrics, type ConsoleMintOutcome } from './console-metrics';
import {
  reasonOfSignal,
  runConsolePipe,
  type ConsoleDirection,
} from './console-pipe';
import {
  consoleRecheckMs,
  consoleUnverifiedMs,
  consoleSetupMs,
  monitorConsoleSession,
} from './console-session-monitor';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
  isWithin,
  type ConsoleCapabilities,
} from './console-session-policy';
import {
  ConsoleSessionStore,
  type ConsoleLimit,
  type ConsoleLimits,
  type ConsoleSession,
} from './console-session.store';
import { VIRTUAL_MACHINES_FEATURE } from '../../../feature-flags/feature-flag.registry';

const shutdownWaitMs = 10_000;
/** How long a host's refusal of console forwarding blocks mints before one may try the host again. */
const forwardingRefusedRetryMs = 60_000;

interface ConsoleSettings extends ConsoleLimits {
  /** Null is no limit, here and below. */
  idleMinutes: number | null;
  maxHours: number | null;
}

/** A minted session with what the machine's console offers, for the response. */
export interface MintedConsole {
  session: ConsoleSession;
  info: MachineConsoleInfo;
}

/** A session whose browser was authorized: the upgrade may proceed. */
export interface AdmittedConsole {
  session: ConsoleSession;
  identity: ConsoleIdentity;
  credentials: BrowserCredentials;
  /** Registered from the claim on, so every way a console ends reaches an admitted session that has not connected yet. */
  controller: AbortController;
}

/** Why a browser was not admitted, as its close reason. */
export interface RefusedConsole {
  refused: 'denied' | 'unverified';
}

interface MintInFlight {
  userId: string;
  revoked: boolean;
}

const limitMs = (value: number | null, unitMs: number) =>
  value === null ? null : value * unitMs;

const isRunning = (state: string) => state === 'running' || state === 'paused';

const conflict = (
  code:
    | 'console_unavailable_state'
    | 'console_setup_required'
    | 'console_restart_required'
    | 'console_unreachable',
  message: string,
  reason?: string,
) =>
  new ConflictException(
    errorBody(code, message, {
      statusCode: 409,
      ...(reason === undefined ? {} : { reason }),
    }),
  );

const limitMessages: Readonly<Record<ConsoleLimit, string>> = {
  machine: 'This machine already has the most consoles open it allows.',
  user: 'You already have the most consoles open you are allowed.',
  total: 'Rebroid already has the most consoles open it allows.',
};

/** What the VNC state of a machine's console means for a mint. */
const refusalOf = (
  info: MachineConsoleInfo,
): { error: ConflictException; outcome: ConsoleMintOutcome } | null => {
  const { vnc } = info;
  switch (vnc.state) {
    case 'ready':
      return null;
    case 'setup-required':
      return {
        outcome: 'setup_required',
        error: conflict(
          'console_setup_required',
          'The machine needs its console set up first.',
          vnc.reason,
        ),
      };
    case 'restart-required':
      return {
        outcome: 'restart_required',
        error: conflict(
          'console_restart_required',
          'The machine needs a restart to use its console.',
        ),
      };
    case 'unreachable':
      return {
        outcome: 'unreachable',
        error: conflict(
          'console_unreachable',
          'The console of this machine is not reachable from Rebroid.',
          vnc.reason,
        ),
      };
  }
};

/** The close reason for a host's failure to report the run or to open its VNC. */
const reasonOfOpenFailure = (error: unknown): ConsoleCloseReason => {
  if (!(error instanceof LibvirtAdapterError)) return 'upstream_failed';
  if (error.reason === 'console_auth_unsupported') {
    return 'console_auth_unsupported';
  }
  return error.kind === 'InvalidState' || error.kind === 'NotFound'
    ? 'machine_stopped'
    : 'upstream_failed';
};

/**
 * Viewer console sessions of virtual machines: minting, admission of the
 * browser's WebSocket, the pipe with its monitor, and every way a console
 * ends. Sessions live in memory only.
 */
@Injectable()
export class ConsoleSessionService
  implements OnModuleInit, OnModuleDestroy, BeforeApplicationShutdown
{
  private readonly logger = new Logger(ConsoleSessionService.name);
  private readonly store = new ConsoleSessionStore();
  /** Open consoles; aborting a controller with a close reason ends its console. */
  private readonly active = new Map<ConsoleSession, AbortController>();
  /**
   * Runs held by something other than a viewer (the automation console), with
   * the owner the machine had then. They end on the same events.
   */
  private readonly watches = new Map<ConsoleRunWatch, string | null>();
  private isShuttingDown = false;
  /** Mints between the permission check and the stored session; a revocation in that window refuses the mint. */
  private readonly minting = new Set<MintInFlight>();
  private stops: (() => void)[] = [];

  constructor(
    private readonly config: ConfigService,
    private readonly model: InventoryReadModel,
    @Inject(LIBVIRT_CONSOLE) private readonly consoles: LibvirtConsolePort,
    @Inject(LIBVIRT_INVENTORY_EVENTS)
    private readonly events: LibvirtInventoryEventsPort,
    private readonly features: FeatureFlagsService,
    private readonly authorization: ConsoleAuthorizationClient,
    private readonly activity: MachineActivityRecorder,
    private readonly metrics: ConsoleMetrics,
    private readonly automation: ConsoleAutomationState,
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
  ) {}

  onModuleInit() {
    this.stops.push(
      this.events.subscribe((change) => this.onChange(change)),
      this.model.subscribe((event) => this.onReadEvent(event)),
      this.features.subscribe(() => {
        if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE))
          this.closeAll('revoked');
      }),
      // A host that is disabled or removed has no console transport left. Turning the feature off disables every host too, and closes with `revoked` above.
      this.hosts.subscribe((hostId, state) => {
        if (
          state.state === 'disabled' &&
          this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)
        ) {
          this.closeForHost(hostId, 'upstream_failed');
        }
      }),
    );
  }
  /** The machines with a console open now, so their live charts keep sampling while someone watches. */
  openMachines(): { hostId: string; uuid: string }[] {
    return [...this.active.keys()].map(({ hostId, uuid }) => ({
      hostId,
      uuid,
    }));
  }

  onModuleDestroy() {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  async beforeApplicationShutdown() {
    this.isShuttingDown = true;
    this.closeAll('closed');
    const deadline = performance.now() + shutdownWaitMs;
    while (
      this.active.size + this.watches.size > 0 &&
      performance.now() < deadline
    ) {
      await delay(50);
    }
  }

  // ---- ending consoles: the surface of the revocation hooks ----

  /**
   * Binds something to a run: it ends with the reason when a console would end
   * for that machine, its owner, its host or the run. Returns the way to let go.
   */
  watchRun(watch: ConsoleRunWatch): () => void {
    this.watches.set(watch, this.model.ownerOf(watch));
    if (this.isShuttingDown) watch.end('closed');
    return () => this.watches.delete(watch);
  }

  /** Closes every console of a machine, and forgets its unopened sessions. */
  closeForMachine(ref: MachineRef, reason: ConsoleCloseReason) {
    this.closeWhere(
      (session) => session.hostId === ref.hostId && session.uuid === ref.uuid,
      reason,
    );
    this.endWatches(
      (watch) => watch.hostId === ref.hostId && watch.uuid === ref.uuid,
      reason,
    );
  }

  /** Closes every console of a host, and forgets its unopened sessions. */
  closeForHost(hostId: string, reason: ConsoleCloseReason) {
    this.closeWhere((session) => session.hostId === hostId, reason);
    this.endWatches((watch) => watch.hostId === hostId, reason);
  }

  /** Closes the consoles of these users, also those that automations have on their machines, and forgets their unopened sessions. Returns how many sessions were closed or forgotten. */
  revokeForUsers(userIds: readonly string[]): number {
    const users = new Set(userIds);
    for (const attempt of this.minting) {
      if (users.has(attempt.userId)) attempt.revoked = true;
    }
    this.endWatches(
      (_, ownerUserId) => ownerUserId !== null && users.has(ownerUserId),
      'revoked',
    );
    return this.closeWhere((session) => users.has(session.userId), 'revoked');
  }

  /** Closes every console and forgets every unopened session. */
  closeAll(reason: ConsoleCloseReason) {
    this.endWatches(() => true, reason);
    for (const attempt of this.minting) attempt.revoked = true;
    return this.closeWhere(() => true, reason);
  }

  // ---- mint ----

  /**
   * Takes a single-use session for the caller to open this machine's console.
   * Fails with the errors of the spec: 404 outside the caller's scope, 503 for
   * a host that is not connected, 409 `console_*` for a machine that is not
   * running or whose console is not ready, 429 over a limit.
   */
  async mint(
    caller: Caller,
    ref: MachineRef,
    capabilities: ConsoleCapabilities,
    signal?: AbortSignal,
  ): Promise<MintedConsole> {
    const attempt: MintInFlight = { userId: caller.userId, revoked: false };
    this.minting.add(attempt);
    try {
      return await this.mintChecked(caller, ref, capabilities, attempt, signal);
    } finally {
      this.minting.delete(attempt);
    }
  }

  private async mintChecked(
    caller: Caller,
    ref: MachineRef,
    capabilities: ConsoleCapabilities,
    attempt: MintInFlight,
    signal?: AbortSignal,
  ): Promise<MintedConsole> {
    // The scope check is the ownership lookup; only the state needs the host.
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    const run = await this.consoles.getRun(ref, signal);
    if (!run) throw new LibvirtAdapterError('NotFound');
    if (!isRunning(run.state)) {
      this.metrics.mint('unavailable_state');
      throw conflict(
        'console_unavailable_state',
        'The machine is not running.',
      );
    }
    const info = await this.consoles.getConsoleInfo(ref, signal);
    const refusal = refusalOf(info);
    if (refusal || info.runId === null) {
      this.metrics.mint(refusal?.outcome ?? 'unavailable_state');
      throw (
        refusal?.error ??
        conflict('console_unavailable_state', 'The machine is not running.')
      );
    }
    if (attempt.revoked || !this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)) {
      this.metrics.mint('revoked');
      throw new ForbiddenException(
        errorBody('forbidden', 'Console access was revoked.', {
          statusCode: 403,
        }),
      );
    }
    this.refuseWhileForwardingRefused(ref);
    const minted = this.store.mint(
      {
        userId: caller.userId,
        scope: caller.scope,
        hostId: ref.hostId,
        uuid: ref.uuid.toLowerCase(),
        runId: info.runId,
        capabilities: { ...capabilities },
      },
      this.settings(),
      Date.now(),
    );
    if ('limit' in minted) {
      this.metrics.mint('limit');
      throw new HttpException(
        errorBody('console_session_limit', limitMessages[minted.limit], {
          statusCode: 429,
        }),
        429,
      );
    }
    this.metrics.mint('minted');
    return { session: minted.session, info };
  }

  /**
   * An SSH host whose sshd recently refused the console channel answers 502
   * `console_forwarding_refused` instead of a console that would not open.
   * After a minute a mint passes again, so the next open tries the host.
   */
  private refuseWhileForwardingRefused(ref: MachineRef) {
    const failure = this.hosts.consoleStatus(ref.hostId).lastFailure;
    if (
      !failure ||
      Date.now() - failure.at.getTime() >= forwardingRefusedRetryMs
    ) {
      return;
    }
    this.metrics.mint('forwarding_refused');
    throw new HttpException(
      errorBody(
        'console_forwarding_refused',
        'The host does not allow console forwarding. Check its SSH configuration.',
        { statusCode: 502 },
      ),
      502,
    );
  }

  // ---- admission ----

  /**
   * Admits a browser to a session, or says why not. Unknown, expired, used
   * and refused sessions all look the same. The session is taken before web
   * is asked, so a session is admitted at most once, and a refusal ends it,
   * also when web could not be reached. The machine is not checked here:
   * `connect` does that, and can tell the browser what happened to it.
   */
  async admit(
    id: string,
    credentials: BrowserCredentials,
    signal?: AbortSignal,
  ): Promise<AdmittedConsole | RefusedConsole> {
    const session = this.store.claim(id, Date.now());
    if (!session) {
      this.metrics.admission('refused');
      return { refused: 'denied' };
    }
    const controller = new AbortController();
    this.active.set(session, controller);
    const refuse = (refused: RefusedConsole['refused']) => {
      this.release(session);
      this.metrics.admission(refused === 'denied' ? 'refused' : refused);
      return { refused };
    };
    if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE))
      return refuse('denied');
    const answer = await this.authorize(session, credentials, signal);
    if (answer.state === 'unreachable') return refuse('unverified');
    if (answer.state === 'refused') return refuse('denied');
    const { identity } = answer;
    if (
      identity.userId !== session.userId ||
      !isWithin(session.capabilities, identity.capabilities) ||
      !this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)
    ) {
      return refuse('denied');
    }
    return { session, identity, credentials, controller };
  }

  /** Forgets a session: one that ended, or was admitted and will not be connected. */
  release(session: ConsoleSession) {
    this.active.delete(session);
    this.store.remove(session);
  }

  /** Asks web about a session's browser. An owner-scoped session whose machine has another owner now is no longer vouched for, whatever web says. */
  private async authorize(
    session: ConsoleSession,
    credentials: BrowserCredentials,
    signal?: AbortSignal,
  ): Promise<ConsoleAuthorization> {
    const answer = await this.authorization.authorize(
      credentials,
      session,
      signal,
    );
    const ref = { hostId: session.hostId, uuid: session.uuid };
    return session.scope === 'owner' &&
      this.model.ownerOf(ref) !== session.userId
      ? { state: 'refused' }
      : answer;
  }

  /** Why the run the session was minted for cannot be opened now, or null when it can. */
  private async runFailure(
    { hostId, uuid, runId }: ConsoleSession,
    signal: AbortSignal,
  ): Promise<ConsoleCloseReason | null> {
    try {
      const run = await this.consoles.getRun({ hostId, uuid }, signal);
      return run !== null && isRunning(run.state) && run.runId === runId
        ? null
        : 'machine_stopped';
    } catch (error) {
      return reasonOfOpenFailure(error);
    }
  }

  // ---- the open console ----

  /**
   * Serves an admitted console on its upgraded socket until it ends, then
   * closes the socket with the reason. Never throws.
   */
  async connect(socket: WebSocket, admitted: AdmittedConsole) {
    const { session, identity, credentials, controller } = admitted;
    const { signal } = controller;
    // A socket error after the close frame must not crash the process.
    socket.on('error', () => undefined);
    const turnAway = (
      reason: ConsoleCloseReason,
      outcome: 'refused' | 'limit',
    ) => {
      this.release(session);
      this.metrics.admission(outcome);
      if (socket.readyState === 1) socket.close(closeCodeOf(reason), reason);
    };
    if (signal.aborted) return turnAway(reasonOfSignal(signal), 'refused');
    if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE))
      return turnAway('revoked', 'refused');
    // Something that ended consoles since the admission and was missed is caught here.
    const failure = await this.runFailure(session, signal);
    if (signal.aborted) return turnAway(reasonOfSignal(signal), 'refused');
    if (failure) return turnAway(failure, 'refused');
    const settings = this.settings();
    const open = this.store.openCounts(session);
    if (
      open.machine >= settings.maxPerMachine ||
      open.user >= settings.maxPerUser ||
      open.total >= settings.maxSessions
    ) {
      return turnAway('limit', 'limit');
    }
    this.metrics.admission('admitted');
    session.open = true;
    this.metrics.opened(session.hostId);
    const policy = consolePolicyOf(session.capabilities);
    const consoleId = randomUUID();
    const startedAt = Date.now();
    const traffic = { to_browser: 0, to_guest: 0 };
    const monitor = monitorConsoleSession(
      socket,
      controller,
      {
        userId: identity.userId,
        accountSessionId: identity.accountSessionId,
        capabilities: session.capabilities,
      },
      (reauthorizeSignal) =>
        this.authorize(session, credentials, reauthorizeSignal),
      {
        setupMs: consoleSetupMs,
        recheckMs: consoleRecheckMs,
        unverifiedMs: consoleUnverifiedMs,
        idleMs: limitMs(settings.idleMinutes, 60_000),
        lifetimeMs: limitMs(settings.maxHours, 3_600_000),
      },
    );
    const ref = { hostId: session.hostId, uuid: session.uuid };
    // What an automation holding the machine takes from the viewer, read for every message.
    const hold = () => this.automation.holdOf(ref);
    const details = () => ({
      consoleId,
      userId: session.userId,
      hostId: session.hostId,
      uuid: session.uuid,
      control: policy.control,
      clipboard: policy.clipboard,
    });
    let established = false;
    let reason: ConsoleCloseReason = 'closed';
    let vnc: Awaited<ReturnType<LibvirtConsolePort['openVnc']>> | undefined;
    try {
      // The browser may have gone while the monitor was being attached.
      signal.throwIfAborted();
      vnc = await this.consoles.openVnc(ref, session.runId, signal);
      signal.throwIfAborted();
      reason = await runConsolePipe({
        socket,
        upstream: vnc.stream,
        policy: () => consolePolicyOf(session.capabilities, hold()),
        onPolicyChange: (listener) =>
          this.automation.subscribe((changed) => {
            if (changed.hostId === ref.hostId && changed.uuid === ref.uuid) {
              listener();
            }
          }),
        signal,
        onInput: monitor.onInput,
        onEstablished: () => {
          established = true;
          monitor.startStreaming();
          this.logger.log({ event: 'vm.console.open', ...details() });
          this.activity.recordConsoleOpened(
            ref,
            session.userId,
            capabilitiesOfPolicy(policy),
          );
        },
        onBytes: (direction: ConsoleDirection, bytes: number) => {
          traffic[direction] += bytes;
          this.metrics.transferred(direction, bytes);
        },
        onDrained: monitor.onDrained,
      });
    } catch (error) {
      vnc?.stream.destroy();
      reason = signal.aborted
        ? reasonOfSignal(signal)
        : reasonOfOpenFailure(error);
    } finally {
      monitor.dispose();
      this.release(session);
      if (socket.readyState === 1) socket.close(closeCodeOf(reason), reason);
      this.metrics.closed(session.hostId, reason);
      this.logger.log({
        event: 'vm.console.close',
        ...details(),
        outcome: reason,
        established,
        durationMs: Date.now() - startedAt,
        bytesToBrowser: traffic.to_browser,
        bytesToGuest: traffic.to_guest,
      });
    }
  }

  // ---- what ends a console ----

  private onChange(change: InventoryChange) {
    if ('uuid' in change) {
      if (
        change.kind === 'machine' &&
        (change.change === 'stopped' || change.change === 'undefined')
      ) {
        const ref = { hostId: change.hostId, uuid: change.uuid.toLowerCase() };
        if (change.change === 'undefined')
          this.closeForMachine(ref, 'machine_stopped');
        else this.onStopped(ref);
      }
      return;
    }
    if (change.kind === 'disconnected') {
      // Unopened sessions cannot be trusted across an outage; open ones carry on while their socket works.
      for (const session of this.store.pending(
        (candidate) => candidate.hostId === change.hostId,
      )) {
        this.store.remove(session);
      }
      return;
    }
    void this.recheckRuns(change.hostId);
  }

  /**
   * Events and the answers to changes come over different connections, so the
   * end of one run can be told after an automation opened the next one. Ask
   * which run the machine is in before ending that.
   */
  private onStopped({ hostId, uuid }: MachineRef) {
    this.closeWhere(
      (session) => session.hostId === hostId && session.uuid === uuid,
      'machine_stopped',
    );
    for (const watch of this.watches.keys())
      if (watch.hostId === hostId && watch.uuid === uuid) {
        void this.recheckRun({ hostId, uuid });
        return;
      }
  }

  /** After a host's events resynced: a machine in a different run, or gone, ends its consoles. */
  private async recheckRuns(hostId: string) {
    const uuids = new Set<string>();
    const sessions = [...this.active.keys(), ...this.store.pending(() => true)];
    for (const bound of [...sessions, ...this.watches.keys()]) {
      if (bound.hostId === hostId) uuids.add(bound.uuid);
    }
    for (const uuid of uuids) await this.recheckRun({ hostId, uuid });
  }

  /** Ends everything of the machine that is bound to another run than the live one. */
  private async recheckRun({ hostId, uuid }: MachineRef) {
    try {
      const run = await this.consoles.getRun({ hostId, uuid });
      if (!run) {
        this.closeForMachine({ hostId, uuid }, 'machine_stopped');
        return;
      }
      this.closeWhere(
        (session) =>
          session.hostId === hostId &&
          session.uuid === uuid &&
          session.runId !== run.runId,
        'machine_stopped',
      );
      this.endWatches(
        (watch) =>
          watch.hostId === hostId &&
          watch.uuid === uuid &&
          watch.runId !== null &&
          watch.runId !== run.runId,
        'machine_stopped',
      );
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'NotFound') {
        this.closeForMachine({ hostId, uuid }, 'machine_stopped');
      }
    }
  }

  private onReadEvent(event: InventoryReadEvent) {
    if (event.kind === 'machine') {
      const ref = { hostId: event.machine.hostId, uuid: event.machine.uuid };
      this.closeWhere(
        (session) =>
          session.scope === 'owner' &&
          session.hostId === ref.hostId &&
          session.uuid === ref.uuid &&
          this.model.ownerOf(ref) !== session.userId,
        'revoked',
      );
      this.endWatches(
        (watch, ownerUserId) =>
          watch.hostId === ref.hostId &&
          watch.uuid === ref.uuid &&
          this.model.ownerOf(ref) !== ownerUserId,
        'revoked',
      );
    }
    if (event.kind === 'machine-removed') {
      this.closeForMachine(
        { hostId: event.hostId, uuid: event.uuid.toLowerCase() },
        event.hostDropped ? 'upstream_failed' : 'machine_stopped',
      );
    }
  }

  private endWatches(
    match: (watch: ConsoleRunWatch, ownerUserId: string | null) => boolean,
    reason: ConsoleCloseReason,
  ) {
    for (const [watch, ownerUserId] of [...this.watches]) {
      if (match(watch, ownerUserId)) watch.end(reason);
    }
  }

  private closeWhere(
    match: (session: ConsoleSession) => boolean,
    reason: ConsoleCloseReason,
  ): number {
    let closed = 0;
    for (const [session, controller] of this.active) {
      if (!match(session)) continue;
      controller.abort(reason);
      closed += 1;
    }
    for (const session of this.store.pending(match)) {
      this.store.remove(session);
      closed += 1;
    }
    return closed;
  }

  private settings(): ConsoleSettings {
    return this.config.getOrThrow<ConsoleSettings>(
      'app.virtualMachines.console',
    );
  }
}
