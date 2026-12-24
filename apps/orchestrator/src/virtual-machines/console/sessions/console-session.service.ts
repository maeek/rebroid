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
import type { Duplex } from 'node:stream';
import type {
  ConsoleProtocol,
  CreateConsoleSession,
} from '@rebroid/core/virtual-machines/console';
import type { BrowserCredentials } from '../../../browser-access/browser-credentials';
import { errorBody } from '../../../common/errors/error-body';
import {
  closeConsoleSocket,
  reasonOfSignal,
  type ConsoleCloseReason,
} from '../../../console-sessions/console-close-reasons';
import {
  ConsoleSessions,
  waitForConsolesToEnd,
  type ConsoleMintAttempt,
} from '../../../console-sessions/console-sessions';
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
import { rdCleanPathErrors } from '../rdp/rdcleanpath';
import { RdCleanPathExchange } from '../rdp/rdcleanpath-exchange';
import { RdpAccessService } from '../rdp/rdp-access.service';
import {
  failureOf,
  performRdpHandshake,
  RdpHandshakeError,
} from '../rdp/rdp-handshake';
import { runRdpPipe, type RdpPipeOptions } from '../rdp/rdp-pipe';
import {
  ConsoleAuthorizationClient,
  type ConsoleAuthorization,
  type ConsoleIdentity,
} from './console-authorization.client';
import type { ConsoleRunWatch } from './console-run-watch';
import { ConsoleMetrics, type ConsoleMintOutcome } from './console-metrics';
import { runConsolePipe, type ConsoleDirection } from './console-pipe';
import {
  consoleTargetKeyOf,
  type VmConsoleSession,
  type VmConsoleSessionData,
} from './console-session';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
  isWithin,
  type ConsoleCapabilities,
} from './console-session-policy';
import { VIRTUAL_MACHINES_FEATURE } from '../../../feature-flags/feature-flag.registry';

/** How long a host's refusal of console forwarding blocks mints before one may try the host again. */
const forwardingRefusedRetryMs = 60_000;

interface ConsoleSettings {
  maxPerMachine: number;
  maxPerUser: number;
  maxSessions: number;
  /** Null is no limit, here and below. */
  idleMinutes: number | null;
  maxHours: number | null;
}

/** A minted session with what the machine's console offers, for the response. */
export interface MintedConsole {
  session: VmConsoleSession;
  info: MachineConsoleInfo;
}

/** A session whose browser was authorized: the upgrade may proceed. */
export interface AdmittedConsole {
  session: VmConsoleSession;
  identity: ConsoleIdentity;
  credentials: BrowserCredentials;
  /** Registered from the claim on, so every way a console ends reaches an admitted session that has not connected yet. */
  controller: AbortController;
}

/** Why a browser was not admitted, as its close reason. */
export interface RefusedConsole {
  refused: 'denied' | 'unverified';
}

const limitMs = (value: number | null, unitMs: number) =>
  value === null ? null : value * unitMs;

const isRunning = (state: string) => state === 'running' || state === 'paused';

const conflict = (
  code:
    | 'console_unavailable_state'
    | 'console_setup_required'
    | 'console_restart_required'
    | 'console_unreachable'
    | 'rdp_blocked_by_workflow'
    | 'rdp_workflow_active'
    | 'rdp_address_unknown',
  message: string,
  reason?: string,
) =>
  new ConflictException(
    errorBody(code, message, {
      statusCode: 409,
      ...(reason === undefined ? {} : { reason }),
    }),
  );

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

/** What the browser's RDP client is told when its session ends before it opened. */
const rdpErrorOf = (reason: ConsoleCloseReason) =>
  reason === 'workflow'
    ? rdCleanPathErrors.workflow
    : rdCleanPathErrors.general;

/**
 * Viewer console sessions of virtual machines, over VNC or RDP: minting,
 * admission of the browser's WebSocket, the pipe with its monitor, and every
 * way a console ends. Sessions live in memory only.
 */
@Injectable()
export class ConsoleSessionService
  implements OnModuleInit, OnModuleDestroy, BeforeApplicationShutdown
{
  private readonly logger = new Logger(ConsoleSessionService.name);
  private readonly sessions = new ConsoleSessions<VmConsoleSessionData>({
    limits: () => {
      const settings = this.settings();
      return {
        maxPerTarget: settings.maxPerMachine,
        maxPerUser: settings.maxPerUser,
        maxSessions: settings.maxSessions,
        idleMs: limitMs(settings.idleMinutes, 60_000),
        lifetimeMs: limitMs(settings.maxHours, 3_600_000),
      };
    },
    isEnabled: () => this.features.isEnabled(VIRTUAL_MACHINES_FEATURE),
    limitCode: 'console_session_limit',
    limitMessages: {
      target: 'This machine already has the most consoles open it allows.',
      user: 'You already have the most consoles open you are allowed.',
      total: 'Rebroid already has the most consoles open it allows.',
    },
    onMint: (outcome) => this.metrics.mint(this.mintedProtocol, outcome),
    closeSocket: closeConsoleSocket,
  });
  /**
   * Runs held by something other than a viewer (the automation console), with
   * the owner the machine had then. They end on the same events.
   */
  private readonly watches = new Map<ConsoleRunWatch, string | null>();
  /** The protocol of the mint that the sessions check and store now, which takes no turn of the event loop. */
  private mintedProtocol: ConsoleProtocol = 'vnc';
  private isShuttingDown = false;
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
    private readonly rdp: RdpAccessService,
  ) {}

  onModuleInit() {
    this.stops.push(
      this.events.subscribe((change) => this.onChange(change)),
      this.model.subscribe((event) => this.onReadEvent(event)),
      this.features.subscribe(() => {
        if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE))
          this.closeAll('revoked');
      }),
      // An RDP session is encrypted, so its input cannot be dropped as a VNC viewer's is.
      this.automation.subscribe(({ hostId, uuid }, { viewerInput }) => {
        if (viewerInput !== 'block') return;
        this.sessions.closeWhere(
          (session) =>
            session.protocol === 'rdp' &&
            session.hostId === hostId &&
            session.uuid === uuid.toLowerCase(),
          'workflow',
        );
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
    return this.sessions.openTargets().map(({ hostId, uuid }) => ({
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
    this.endWatches(() => true, 'closed');
    await Promise.all([
      this.sessions.shutdown(),
      waitForConsolesToEnd(() => this.watches.size === 0),
    ]);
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
    this.closeViewers(ref, reason);
    this.endWatches(
      (watch) => watch.hostId === ref.hostId && watch.uuid === ref.uuid,
      reason,
    );
  }

  /** Closes every console of a host, and forgets its unopened sessions. */
  closeForHost(hostId: string, reason: ConsoleCloseReason) {
    this.sessions.closeWhere((session) => session.hostId === hostId, reason);
    this.endWatches((watch) => watch.hostId === hostId, reason);
  }

  /** Closes the consoles of these users, also those that automations have on their machines, and forgets their unopened sessions. Returns how many sessions were closed or forgotten. */
  revokeForUsers(userIds: readonly string[]): number {
    const users = new Set(userIds);
    this.endWatches(
      (_, ownerUserId) => ownerUserId !== null && users.has(ownerUserId),
      'revoked',
    );
    return this.sessions.revokeForUsers(userIds);
  }

  /** Closes every console and forgets every unopened session. */
  closeAll(reason: ConsoleCloseReason) {
    this.endWatches(() => true, reason);
    return this.sessions.closeAll(reason);
  }

  // ---- mint ----

  /**
   * Takes a single-use session for the caller to open this machine's console.
   * Fails with the errors of the spec: 404 outside the caller's scope, 503 for
   * a host that is not connected, 409 `console_*` for a machine that is not
   * running or whose console is not ready, 429 over a limit. RDP does not need
   * the VNC console, but both capabilities, an address and no workflow on the
   * machine: 403 and 409 `rdp_*`.
   */
  mint(
    caller: Caller,
    ref: MachineRef,
    request: CreateConsoleSession,
    signal?: AbortSignal,
  ): Promise<MintedConsole> {
    return this.sessions.mint(caller.userId, (attempt) =>
      this.mintChecked(caller, ref, request, attempt, signal),
    );
  }

  private async mintChecked(
    caller: Caller,
    ref: MachineRef,
    { capabilities, protocol, duringAutomation }: CreateConsoleSession,
    attempt: ConsoleMintAttempt<VmConsoleSessionData>,
    signal?: AbortSignal,
  ): Promise<MintedConsole> {
    // The scope check is the ownership lookup; only the state needs the host.
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    if (protocol === 'rdp') this.assertFullAccess(capabilities);
    const run = await this.consoles.getRun(ref, signal);
    if (!run) throw new LibvirtAdapterError('NotFound');
    if (!isRunning(run.state)) {
      this.metrics.mint(protocol, 'unavailable_state');
      throw conflict(
        'console_unavailable_state',
        'The machine is not running.',
      );
    }
    const info = await this.consoles.getConsoleInfo(ref, signal);
    const refusal = protocol === 'vnc' ? refusalOf(info) : null;
    if (refusal || info.runId === null) {
      this.metrics.mint(protocol, refusal?.outcome ?? 'unavailable_state');
      throw (
        refusal?.error ??
        conflict('console_unavailable_state', 'The machine is not running.')
      );
    }
    if (protocol === 'rdp') await this.assertRdpAddress(caller, ref, signal);
    this.mintedProtocol = protocol;
    // A revocation answers before the host's refusal of forwarding does.
    attempt.assertAllowed();
    if (protocol === 'rdp') this.refuseDuringWorkflow(ref, duringAutomation);
    else this.refuseWhileForwardingRefused(ref);
    const session = attempt.store({
      id: randomUUID(),
      userId: caller.userId,
      targetKey: consoleTargetKeyOf(ref),
      scope: caller.scope,
      hostId: ref.hostId,
      uuid: ref.uuid.toLowerCase(),
      runId: info.runId,
      capabilities: { ...capabilities },
      protocol,
      duringAutomation,
    });
    return { session, info };
  }

  /** The bytes of an RDP session are encrypted between the browser and the guest, so neither right can be withheld. */
  private assertFullAccess({ control, clipboard }: ConsoleCapabilities) {
    if (control && clipboard) return;
    this.metrics.mint('rdp', 'needs_full_access');
    throw new ForbiddenException(
      errorBody(
        'rdp_needs_full_access',
        'Remote Desktop needs permission to control the machine and use its clipboard.',
        { statusCode: 403 },
      ),
    );
  }

  private async assertRdpAddress(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ) {
    if (await this.rdp.hasAddress(caller, ref, signal)) return;
    this.metrics.mint('rdp', 'address_unknown');
    throw conflict(
      'rdp_address_unknown',
      'The network address of the machine is not known.',
    );
  }

  /** Whether a workflow on the machine keeps an RDP session from opening, and why. */
  private workflowHold(
    { hostId, uuid }: MachineRef,
    duringAutomation: boolean,
  ): 'rdp_blocked_by_workflow' | 'rdp_workflow_active' | null {
    const { automation, viewerInput } = this.automation.viewOf({
      hostId,
      uuid: uuid.toLowerCase(),
    });
    if (viewerInput === 'block') return 'rdp_blocked_by_workflow';
    return automation === 'active' && !duringAutomation
      ? 'rdp_workflow_active'
      : null;
  }

  private refuseDuringWorkflow(ref: MachineRef, duringAutomation: boolean) {
    const hold = this.workflowHold(ref, duringAutomation);
    if (!hold) return;
    this.metrics.mint('rdp', 'workflow');
    throw conflict(
      hold,
      hold === 'rdp_blocked_by_workflow'
        ? 'A workflow is using this machine and blocks input.'
        : 'A workflow is using this machine.',
    );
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
    this.metrics.mint('vnc', 'forwarding_refused');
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
    const claimed = this.sessions.claim(id);
    if (!claimed) {
      this.metrics.admission('unknown', 'refused');
      return { refused: 'denied' };
    }
    const { session, controller } = claimed;
    const refuse = (refused: RefusedConsole['refused']) => {
      this.release(session);
      this.metrics.admission(
        session.protocol,
        refused === 'denied' ? 'refused' : refused,
      );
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
      !this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)
    ) {
      return refuse('denied');
    }
    return { session, identity, credentials, controller };
  }

  /** Forgets a session: one that ended, or was admitted and will not be connected. */
  release(session: VmConsoleSession) {
    this.sessions.release(session);
  }

  /**
   * Asks web about a session's browser. An account that lost a capability of
   * the session is refused. An owner-scoped session whose machine has another
   * owner now is no longer vouched for, whatever web says.
   */
  private async authorize(
    session: VmConsoleSession,
    credentials: BrowserCredentials,
    signal?: AbortSignal,
  ): Promise<ConsoleAuthorization> {
    const answer = await this.authorization.authorize(
      credentials,
      session,
      signal,
    );
    const ref = { hostId: session.hostId, uuid: session.uuid };
    const lostOwner =
      session.scope === 'owner' && this.model.ownerOf(ref) !== session.userId;
    const lostCapability =
      answer.state === 'granted' &&
      !isWithin(session.capabilities, answer.identity.capabilities);
    return lostOwner || lostCapability ? { state: 'refused' } : answer;
  }

  /** Why the run the session was minted for cannot be opened now, or null when it can. */
  private async runFailure(
    { hostId, uuid, runId }: VmConsoleSession,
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
    const { protocol } = session;
    // The browser's RDP client speaks first, so its request can be here already.
    const exchange =
      protocol === 'rdp' ? new RdCleanPathExchange(socket) : null;
    // Before the monitor's own listener, which closes the socket.
    if (exchange) {
      signal.addEventListener(
        'abort',
        () => exchange.refuse(rdpErrorOf(reasonOfSignal(signal))),
        { once: true },
      );
    }
    // A socket error after the close frame must not crash the process.
    socket.on('error', () => undefined);
    const turnAway = (
      reason: ConsoleCloseReason,
      outcome: 'refused' | 'limit',
    ) => {
      this.release(session);
      this.metrics.admission(protocol, outcome);
      exchange?.refuse(rdpErrorOf(reason));
      closeConsoleSocket(socket, reason);
    };
    if (signal.aborted) return turnAway(reasonOfSignal(signal), 'refused');
    if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE))
      return turnAway('revoked', 'refused');
    // Something that ended consoles since the admission and was missed is caught here.
    const failure = await this.runFailure(session, signal);
    if (signal.aborted) return turnAway(reasonOfSignal(signal), 'refused');
    if (failure) return turnAway(failure, 'refused');
    // A workflow may have come since the mint, which the user was not asked about.
    if (exchange && this.workflowHold(session, session.duringAutomation)) {
      return turnAway('workflow', 'refused');
    }
    const monitor = this.sessions.open(
      admitted,
      socket,
      identity,
      (reauthorizeSignal) =>
        this.authorize(session, credentials, reauthorizeSignal),
    );
    if (!monitor) return turnAway('limit', 'limit');
    this.metrics.admission(protocol, 'admitted');
    this.metrics.opened(protocol, session.hostId);
    const policy = consolePolicyOf(session.capabilities);
    const consoleId = randomUUID();
    const startedAt = Date.now();
    const traffic = { to_browser: 0, to_guest: 0 };
    const ref = { hostId: session.hostId, uuid: session.uuid };
    // What an automation holding the machine takes from the viewer, read for every message.
    const hold = () => this.automation.holdOf(ref);
    const details = () => ({
      consoleId,
      userId: session.userId,
      hostId: session.hostId,
      uuid: session.uuid,
      protocol,
      control: policy.control,
      clipboard: policy.clipboard,
    });
    let established = false;
    let reason: ConsoleCloseReason = 'closed';
    const onEstablished = () => {
      established = true;
      monitor.startStreaming();
      this.logger.log({ event: 'vm.console.open', ...details() });
      this.activity.recordConsoleOpened(
        ref,
        session.userId,
        capabilitiesOfPolicy(policy),
      );
    };
    const onBytes = (direction: ConsoleDirection, bytes: number) => {
      traffic[direction] += bytes;
      this.metrics.transferred(protocol, direction, bytes);
    };
    const { onInput, onDrained } = monitor;
    let vnc: Awaited<ReturnType<LibvirtConsolePort['openVnc']>> | undefined;
    try {
      // The browser may have gone while the monitor was being attached.
      signal.throwIfAborted();
      if (exchange) {
        // Its handshake has a deadline of its own, longer than the monitor's.
        monitor.startStreaming();
        reason = await this.serveRdp(session, exchange, {
          socket,
          signal,
          onInput,
          onEstablished,
          onBytes,
          onDrained,
        });
      } else {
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
          onInput,
          onEstablished,
          onBytes,
          onDrained,
        });
      }
    } catch (error) {
      vnc?.stream.destroy();
      reason = signal.aborted
        ? reasonOfSignal(signal)
        : reasonOfOpenFailure(error);
    } finally {
      monitor.dispose();
      this.release(session);
      closeConsoleSocket(socket, reason);
      this.metrics.closed(protocol, session.hostId, reason);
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

  /** Opens the guest's RDP server for a browser and copies bytes until the session ends. Fails only with the signal's reason. */
  private async serveRdp(
    { hostId, uuid, runId }: VmConsoleSession,
    exchange: RdCleanPathExchange,
    {
      onEstablished,
      ...pipe
    }: Omit<RdpPipeOptions, 'guest' | 'onAccepted'> & {
      onEstablished: () => void;
    },
  ): Promise<ConsoleCloseReason> {
    const ref = { hostId, uuid };
    let guest: Duplex | undefined;
    try {
      const opened = await performRdpHandshake({
        request: exchange.request,
        openGuest: async (within) => {
          const address = this.rdp.storedAddressOf(ref);
          return (await this.consoles.openRdp(ref, runId, address, within))
            .stream;
        },
        checkCertificate: (fingerprint) => {
          if (!this.rdp.accepts(ref, fingerprint)) {
            throw new RdpHandshakeError(rdCleanPathErrors.certificateChanged);
          }
        },
        signal: pipe.signal,
      });
      guest = opened.guest;
      pipe.signal.throwIfAborted();
      exchange.accept(opened.answer);
      onEstablished();
      return await runRdpPipe({
        ...pipe,
        guest,
        onAccepted: () => this.rdp.pin(ref, opened.fingerprint),
      });
    } catch (error) {
      guest?.destroy();
      pipe.signal.throwIfAborted();
      const { code, x224, closeReason } = failureOf(error);
      exchange.refuse(code, x224);
      return closeReason;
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
      this.sessions.forgetPending(
        (session) => session.hostId === change.hostId,
      );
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
    this.closeViewers({ hostId, uuid }, 'machine_stopped');
    for (const watch of this.watches.keys())
      if (watch.hostId === hostId && watch.uuid === uuid) {
        void this.recheckRun({ hostId, uuid });
        return;
      }
  }

  /** After a host's events resynced: a machine in a different run, or gone, ends its consoles. */
  private async recheckRuns(hostId: string) {
    const uuids = new Set<string>();
    for (const bound of [...this.sessions.list(), ...this.watches.keys()]) {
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
      this.sessions.closeWhere(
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
      this.sessions.closeWhere(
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

  /** Closes the viewers' consoles of a machine, and leaves its watches alone. */
  private closeViewers(ref: MachineRef, reason: ConsoleCloseReason) {
    this.sessions.closeWhere(
      (session) => session.hostId === ref.hostId && session.uuid === ref.uuid,
      reason,
    );
  }

  private settings(): ConsoleSettings {
    return this.config.getOrThrow<ConsoleSettings>(
      'app.virtualMachines.console',
    );
  }
}
