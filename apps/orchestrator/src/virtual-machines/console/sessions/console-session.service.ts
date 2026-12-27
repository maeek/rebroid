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
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import {
  readRemoteDesktopOptions,
  type RemoteDesktopSession,
} from '@rebroid/core/contracts/remote-desktops';
import type { CreateMachineConnectionSession } from '@rebroid/core/virtual-machines/connections';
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
  type MachineRun,
  LIBVIRT_INVENTORY_EVENTS,
  type InventoryChange,
  type LibvirtInventoryEventsPort,
} from '@rebroid/libvirt-adapter/contracts';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../../libvirt/contracts/libvirt-hosts.port';
import { browserSignInOf } from '../../../saved-sign-ins/contracts/browser-sign-in';
import {
  SAVED_SIGN_INS,
  type SavedSignInsPort,
} from '../../../saved-sign-ins/contracts/saved-sign-ins.port';
import { MachineActivityRecorder } from '../../activity/machine-activity.recorder';
import { ConsoleAutomationState } from '../automation/console-automation-state';
import { InventoryReadModel } from '../../inventory/inventory-read-model.service';
import type { InventoryReadEvent } from '../../inventory/inventory-read-types';
import type { Caller } from '../../scope/caller';
import { isSameTarget } from '../../metadata/machine-metadata.rules';
import { ConnectionAttempts } from '../connections/connection-attempts';
import { tooManyConnections } from '../connections/connection-errors';
import {
  MachineConnectionsService,
  signInConnectionOf,
} from '../connections/machine-connections.service';
import { rdCleanPathErrors } from '../../../console-sessions/rdp/rdcleanpath';
import { RdCleanPathExchange } from '../../../console-sessions/rdp/rdcleanpath-exchange';
import { RdpAccessService } from '../rdp/rdp-access.service';
import { serveRdp } from '../../../console-sessions/rdp/serve-rdp';
import { SignInExchange } from '../../../console-sessions/sign-in-exchange';
import { remoteSessionNotOpen } from '../../../console-sessions/ssh/ssh-file-errors';
import type { SshFiles } from '../../../console-sessions/ssh/ssh-files';
import {
  serveSsh,
  serveSshFiles,
} from '../../../console-sessions/ssh/serve-ssh';
import { serveVnc } from '../../../console-sessions/vnc/serve-vnc';
import {
  ConsoleAuthorizationClient,
  type ConsoleAuthorization,
  type ConsoleIdentity,
} from './console-authorization.client';
import type { ConsoleRunWatch } from './console-run-watch';
import { ConsoleMetrics, type ConsoleMintOutcome } from './console-metrics';
import {
  runConsolePipe,
  type ConsoleDirection,
  type ConsolePipeOptions,
} from '../../../console-sessions/vnc/console-pipe';
import {
  consoleTargetKeyOf,
  givesWayToWorkflows,
  type VmConsoleSession,
  type VmConsoleSessionData,
} from './console-session';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
  isWithin,
  type ConsoleCapabilities,
} from '../../../console-sessions/vnc/console-session-policy';
import { isRelayDown } from '../../../stream-relay/contracts/stream-relay.port';
import { guestFailureOf } from './guest-failure';
import {
  type FeatureFlagKey,
  VIRTUAL_MACHINES_FEATURE,
} from '../../../feature-flags/feature-flag.registry';

/** Linked remote desktops belong to this feature as well: without it none opens, and the open ones end. */
const linkedFeature = 'feature.remote-desktops' satisfies FeatureFlagKey;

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
  protocol: ConsoleProtocol;
  info: MachineConsoleInfo;
  /** The caller's own, for RDP, where the browser signs in itself. */
  signIn: RemoteDesktopSession['signIn'];
}

/** A minted session of a linked remote desktop, with the caller's saved sign-in where the browser signs in itself. */
export interface MintedConnection {
  session: VmConsoleSession;
  signIn: RemoteDesktopSession['signIn'];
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

/** The browser's side of what comes before a session opens. */
type ConsoleExchange =
  | { kind: 'rdp'; rdp: RdCleanPathExchange }
  | { kind: 'sign-in'; signIn: SignInExchange }
  /** The machine's own VNC console needs nothing. */
  | { kind: 'none' };

/** Reads the socket from here on, except for the machine's own VNC console. */
const startExchange = (
  { protocol, connection }: VmConsoleSession,
  socket: WebSocket,
  signal: AbortSignal,
): ConsoleExchange => {
  if (protocol === 'rdp') {
    return { kind: 'rdp', rdp: new RdCleanPathExchange(socket) };
  }
  return connection
    ? { kind: 'sign-in', signIn: new SignInExchange(socket, signal) }
    : { kind: 'none' };
};

/** Tells a browser that waits for an answer that there is no session. */
const endExchange = (exchange: ConsoleExchange, reason: ConsoleCloseReason) => {
  if (exchange.kind === 'rdp') exchange.rdp.refuse(rdpErrorOf(reason));
  if (exchange.kind === 'sign-in') exchange.signIn.dispose();
};

/** What a session tells about itself while it is served. */
type ConsoleServing = Pick<
  ConsolePipeOptions,
  'socket' | 'signal' | 'onInput' | 'onEstablished' | 'onBytes' | 'onDrained'
>;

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
 * Viewer console sessions of virtual machines, over VNC or RDP, and those of
 * the remote desktops linked to a machine: minting, admission of the browser's
 * WebSocket, the pipe with its monitor, and every way a console ends. Sessions
 * live in memory only.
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
  /** The files of every SSH session that is open. */
  private readonly files = new Map<VmConsoleSession, SshFiles>();
  /** The protocol of the mint that the sessions check and store now, which takes no turn of the event loop. */
  private mintedProtocol: RemoteDesktopProtocol = 'vnc';
  private readonly connectionAttempts = new ConnectionAttempts();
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
    private readonly connections: MachineConnectionsService,
    @Inject(SAVED_SIGN_INS)
    private readonly signIns: Pick<SavedSignInsPort, 'open'>,
  ) {}

  onModuleInit() {
    this.stops.push(
      this.events.subscribe((change) => this.onChange(change)),
      this.model.subscribe((event) => this.onReadEvent(event)),
      this.features.subscribe(() => {
        if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE))
          this.closeAll('revoked');
        if (!this.features.isEnabled(linkedFeature))
          this.sessions.closeWhere(
            (session) => session.connection !== null,
            'revoked',
          );
      }),
      this.automation.subscribe(({ hostId, uuid }, { viewerInput }) => {
        if (viewerInput !== 'block') return;
        this.sessions.closeWhere(
          (session) =>
            givesWayToWorkflows(session) &&
            session.hostId === hostId &&
            session.uuid === uuid.toLowerCase(),
          'workflow',
        );
      }),
      // With `revoked` no browser connects again by itself and sends what was typed for the computer before.
      this.connections.subscribe(({ hostId, uuid }, connectionId) => {
        this.sessions.closeWhere(
          (session) =>
            session.connection?.id === connectionId &&
            session.hostId === hostId &&
            session.uuid === uuid.toLowerCase(),
          'revoked',
        );
      }),
      this.rdp.subscribe(({ hostId, uuid }) => {
        this.sessions.closeWhere(
          (session) =>
            session.protocol === 'rdp' &&
            session.connection === null &&
            session.hostId === hostId &&
            session.uuid === uuid.toLowerCase(),
          'revoked',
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
    {
      capabilities,
      protocol,
      duringAutomation,
      askSignIn,
    }: CreateConsoleSession,
    attempt: ConsoleMintAttempt<VmConsoleSessionData>,
    signal?: AbortSignal,
  ): Promise<MintedConsole> {
    // The scope check is the ownership lookup; only the state needs the host.
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    if (protocol === 'rdp') this.assertFullAccess(capabilities);
    await this.requireRun(ref, protocol, signal);
    const info = await this.consoles.getConsoleInfo(ref, signal);
    const refusal = protocol === 'vnc' ? refusalOf(info) : null;
    if (refusal || info.runId === null) {
      this.metrics.mint(protocol, refusal?.outcome ?? 'unavailable_state');
      throw (
        refusal?.error ??
        conflict('console_unavailable_state', 'The machine is not running.')
      );
    }
    if (
      protocol === 'rdp' &&
      !(await this.rdp.hasAddress(caller, ref, signal))
    ) {
      this.refuseUnknownAddress(protocol);
    }
    const address = this.rdp.storedAddressOf(ref);
    const signIn =
      protocol === 'rdp' && !askSignIn
        ? await this.rdp.openSignIn(caller, ref)
        : null;
    // From here on nothing waits, so an address that changes later ends the stored session.
    if (signIn && this.rdp.storedAddressOf(ref) !== address) {
      throw new LibvirtAdapterError('InvalidState');
    }
    this.mintedProtocol = protocol;
    // A revocation answers before the host's refusal of forwarding does.
    attempt.assertAllowed();
    if (protocol === 'rdp') {
      this.refuseDuringWorkflow(ref, protocol, duringAutomation);
    } else this.refuseWhileForwardingRefused(ref);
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
      connection: null,
      settings: null,
      askSignIn,
      filesOnly: false,
      duringAutomation,
    });
    return { session, protocol, info, signIn: browserSignInOf(signIn) };
  }

  /**
   * Takes a single-use session for the caller to open a remote desktop linked
   * to this machine. It needs both capabilities, which web answers for when the
   * browser comes, a running machine and no workflow on it. Another way to
   * reach the guest does not lift what the machine's own console is held to.
   */
  mintConnection(
    caller: Caller,
    ref: MachineRef,
    connectionId: string,
    { duringAutomation, askSignIn, filesOnly }: CreateMachineConnectionSession,
    signal?: AbortSignal,
  ): Promise<MintedConnection> {
    return this.sessions.mint(caller.userId, async (attempt) => {
      const asked = this.connections.get(caller, ref, connectionId);
      const { protocol, host, port } = asked;
      if (filesOnly && protocol !== 'ssh') {
        throw new LibvirtAdapterError('Unsupported');
      }
      const { runId } = await this.requireRun(ref, protocol, signal);
      await this.connections.assertReachable(ref, asked, signal);
      if (
        host === null &&
        !(await this.rdp.findsAddress(caller, ref, signal))
      ) {
        this.refuseUnknownAddress(protocol);
      }
      // The browser signs in to RDP itself, so it gets the caller's own sign-in.
      const signIn =
        protocol === 'rdp' && !askSignIn
          ? await this.signIns.open(caller.userId, signInConnectionOf(asked))
          : null;
      // From here on nothing waits, so whatever changes later ends the stored session.
      if (
        !isSameTarget(asked, this.connections.get(caller, ref, connectionId))
      ) {
        throw new LibvirtAdapterError('InvalidState');
      }
      this.mintedProtocol = protocol;
      attempt.assertAllowed();
      this.features.assertEnabled(linkedFeature);
      this.refuseDuringWorkflow(ref, protocol, duringAutomation);
      if (!this.connectionAttempts.take(caller.userId)) {
        this.metrics.mint(protocol, 'rate_limited');
        throw tooManyConnections();
      }
      const session = attempt.store({
        id: randomUUID(),
        userId: caller.userId,
        targetKey: consoleTargetKeyOf(ref),
        scope: caller.scope,
        hostId: ref.hostId,
        uuid: ref.uuid.toLowerCase(),
        runId,
        capabilities: { control: true, clipboard: true },
        protocol,
        connection: { id: connectionId, protocol, host, port },
        settings: readRemoteDesktopOptions(asked.options),
        askSignIn,
        filesOnly,
        duringAutomation,
      });
      return { session, signIn: browserSignInOf(signIn) };
    });
  }

  /** The run the machine is in. Refuses one that is off. */
  private async requireRun(
    ref: MachineRef,
    protocol: RemoteDesktopProtocol,
    signal?: AbortSignal,
  ): Promise<MachineRun & { runId: number }> {
    const run = await this.consoles.getRun(ref, signal);
    if (!run) throw new LibvirtAdapterError('NotFound');
    const { runId, state } = run;
    if (!isRunning(state) || runId === null) {
      this.metrics.mint(protocol, 'unavailable_state');
      throw conflict(
        'console_unavailable_state',
        'The machine is not running.',
      );
    }
    return { runId, state };
  }

  /** Rebroid copies the bytes of an RDP session without reading them, so neither right can be withheld. */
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

  private refuseUnknownAddress(protocol: RemoteDesktopProtocol): never {
    this.metrics.mint(protocol, 'address_unknown');
    throw conflict(
      'rdp_address_unknown',
      'The network address of the machine is not known.',
    );
  }

  /** Whether a workflow on the machine keeps a session that gives way to it from opening, and why. */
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

  private refuseDuringWorkflow(
    ref: MachineRef,
    protocol: RemoteDesktopProtocol,
    duringAutomation: boolean,
  ) {
    const hold = this.workflowHold(ref, duringAutomation);
    if (!hold) return;
    this.metrics.mint(protocol, 'workflow');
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
    this.files.delete(session);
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
    const { protocol, connection } = session;
    // A browser may speak first, so its request can be here already.
    const exchange = startExchange(session, socket, signal);
    // Before the monitor's own listener, which closes the socket.
    signal.addEventListener(
      'abort',
      () => endExchange(exchange, reasonOfSignal(signal)),
      { once: true },
    );
    // A socket error after the close frame must not crash the process.
    socket.on('error', () => undefined);
    const turnAway = (
      reason: ConsoleCloseReason,
      outcome: 'refused' | 'limit',
    ) => {
      this.release(session);
      this.metrics.admission(protocol, outcome);
      endExchange(exchange, reason);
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
    if (
      givesWayToWorkflows(session) &&
      this.workflowHold(session, session.duringAutomation)
    ) {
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
    const details = () => ({
      consoleId,
      userId: session.userId,
      hostId: session.hostId,
      uuid: session.uuid,
      protocol,
      ...(connection && { connectionId: connection.id }),
      control: policy.control,
      clipboard: policy.clipboard,
    });
    let established = false;
    let isRelayUp = true;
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
    try {
      // The browser may have gone while the monitor was being attached.
      signal.throwIfAborted();
      // Each of these has deadlines of its own, longer than the monitor's: a person may be typing.
      if (exchange.kind !== 'none') monitor.startStreaming();
      reason = await this.serve(
        session,
        exchange,
        { socket, signal, onInput, onEstablished, onBytes, onDrained },
        () => {
          isRelayUp = false;
        },
      );
      // Closed, silent and speaking something else are one answer, or a typed address would make this a port scanner.
      if (
        connection &&
        !established &&
        isRelayUp &&
        reason === 'upstream_failed'
      ) {
        reason = 'remote_target_unreachable';
      }
    } catch (error) {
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

  /** Opens what the session is for and serves it. Resolves with why it ended. */
  private async serve(
    session: VmConsoleSession,
    exchange: ConsoleExchange,
    serving: ConsoleServing,
    onRelayDown: () => void,
  ): Promise<ConsoleCloseReason> {
    const { hostId, uuid, runId, connection } = session;
    const ref = { hostId, uuid };
    const open = async (within: AbortSignal) => {
      if (!connection) return this.openRdp(session, within);
      try {
        return await this.connections.open(ref, runId, connection, within);
      } catch (error) {
        if (isRelayDown(error)) onRelayDown();
        throw error;
      }
    };
    const identity = connection
      ? this.connections.identityOf(ref, connection)
      : this.rdp.identityOf(ref);
    if (exchange.kind === 'rdp') {
      return serveRdp({ ...serving, exchange: exchange.rdp, open, identity });
    }
    if (exchange.kind === 'sign-in' && connection && !session.askSignIn) {
      // With the options that this session runs with, whatever is saved by now.
      const { settings: options } = session;
      exchange.signIn.offer(() =>
        this.signIns.open(session.userId, { ...connection, options }),
      );
    }
    if (exchange.kind === 'sign-in' && session.protocol === 'ssh') {
      const { onDrained: _, ...terminal } = serving;
      const serve = session.filesOnly ? serveSshFiles : serveSsh;
      return serve({
        ...terminal,
        command: session.settings?.command,
        exchange: exchange.signIn,
        open,
        identity,
        onFiles: (files) => this.files.set(session, files),
      });
    }
    const pipe = {
      ...serving,
      // What an automation holding the machine takes from the viewer, read for every message.
      policy: () =>
        consolePolicyOf(
          session.settings?.viewOnly
            ? { control: false, clipboard: false }
            : session.capabilities,
          this.automation.holdOf(ref),
        ),
      onPolicyChange: (listener: () => void) =>
        this.automation.subscribe((changed) => {
          if (changed.hostId === hostId && changed.uuid === uuid) listener();
        }),
    };
    if (exchange.kind === 'sign-in') {
      return serveVnc({
        ...pipe,
        exclusive: session.settings?.exclusive,
        exchange: exchange.signIn,
        open,
      });
    }
    const { stream } = await this.consoles.openVnc(ref, runId, serving.signal);
    if (serving.signal.aborted) {
      stream.destroy();
      serving.signal.throwIfAborted();
    }
    return runConsolePipe({ ...pipe, upstream: stream });
  }

  /** Connects to the RDP server of the session's guest. */
  private async openRdp(
    { hostId, uuid, runId }: VmConsoleSession,
    signal: AbortSignal,
  ) {
    const ref = { hostId, uuid };
    const address = this.rdp.storedAddressOf(ref);
    try {
      const { stream } = await this.consoles.openRdp(
        ref,
        runId,
        address,
        signal,
      );
      return stream;
    } catch (error) {
      throw guestFailureOf(error);
    }
  }

  /** The files behind an open SSH session of the caller, on a remote desktop linked to a machine. */
  filesOf(
    caller: Caller,
    ref: MachineRef,
    connectionId: string,
    sessionId: string,
  ): SshFiles {
    for (const [session, files] of this.files) {
      if (
        session.id === sessionId &&
        session.connection?.id === connectionId &&
        session.targetKey === consoleTargetKeyOf(ref) &&
        session.userId === caller.userId
      )
        return files;
    }
    throw remoteSessionNotOpen();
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
