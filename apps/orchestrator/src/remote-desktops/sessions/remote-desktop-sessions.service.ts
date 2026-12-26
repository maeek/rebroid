import type { WebSocket } from '@fastify/websocket';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  type CreateRemoteDesktopSession,
  readRemoteDesktopOptions,
  type RemoteDesktopSession as RemoteDesktopSessionView,
} from '@rebroid/core/contracts/remote-desktops';
import { randomUUID } from 'node:crypto';
import type { BrowserCredentials } from '../../browser-access/browser-credentials';
import { getErrorMessage } from '../../common/error-message';
import {
  closeConsoleSocket,
  type ConsoleCloseReason,
  reasonOfSignal,
} from '../../console-sessions/console-close-reasons';
import { ConsoleFailure } from '../../console-sessions/console-failure';
import type { ConsoleMonitor } from '../../console-sessions/console-session-monitor';
import {
  type ClaimedConsole,
  ConsoleSessions,
  waitForConsolesToEnd,
} from '../../console-sessions/console-sessions';
import { remoteSessionNotOpen } from '../../console-sessions/ssh/ssh-file-errors';
import type { SshFiles } from '../../console-sessions/ssh/ssh-files';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { browserSignInOf } from '../../saved-sign-ins/contracts/browser-sign-in';
import {
  SAVED_SIGN_INS,
  type SavedSignInsPort,
} from '../../saved-sign-ins/contracts/saved-sign-ins.port';
import {
  STREAM_RELAY,
  isRelayDown,
  StreamRelayError,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import {
  remoteDesktopNotFound,
  remoteDesktopUnavailable,
  tooManyAttempts,
} from '../desktops/remote-desktop-errors';
import { RemoteDesktopIdentities } from '../desktops/remote-desktop-identities';
import {
  isSameEndpoint,
  type RemoteDesktop,
} from '../persistence/remote-desktop.entity';
import { RemoteDesktopsRepository } from '../persistence/remote-desktops.repository';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import type { Caller } from '../scope/caller';
import { RemoteDesktopAccessClient } from './remote-desktop-access.client';
import { RemoteDesktopAttempts } from './remote-desktop-attempts';
import {
  type RemoteDesktopExchange,
  startExchange,
} from './remote-desktop-exchange';
import {
  type RemoteDesktopDirection,
  RemoteDesktopMetrics,
} from './remote-desktop-metrics';
import {
  type RemoteDesktopSession,
  type RemoteDesktopSessionData,
  remoteDesktopSessionsPath,
  targetKeyOf,
} from './remote-desktop-session';

const limits = {
  maxPerTarget: 4,
  maxPerUser: 8,
  maxSessions: 64,
  idleMs: null,
  lifetimeMs: 12 * 3_600_000,
};

/** What a failed connection tells the browser. Nothing says more about the computer than that it did not answer. */
const failureOf = (error: unknown): unknown => {
  const code = error instanceof StreamRelayError ? error.code : null;
  if (code === 'target_refused')
    return new ConsoleFailure('remote_target_not_allowed');
  return code === 'busy' ? new ConsoleFailure('limit') : error;
};

/** A session whose browser was authorized: the upgrade may proceed. */
export interface AdmittedRemoteDesktop extends ClaimedConsole<RemoteDesktopSessionData> {
  credentials: BrowserCredentials;
}

/** Why a browser was not admitted, as its close reason. */
export interface RefusedRemoteDesktop {
  refused: 'denied' | 'unverified';
}

/**
 * The sessions of remote desktops: a mint for each, the admission of the
 * browser's WebSocket, the connection through the stream relay and every way
 * a session ends. They live in memory only.
 */
@Injectable()
export class RemoteDesktopSessionsService
  implements OnModuleInit, OnModuleDestroy, BeforeApplicationShutdown
{
  private readonly logger = new Logger(RemoteDesktopSessionsService.name);
  private readonly sessions = new ConsoleSessions<RemoteDesktopSessionData>({
    limits: () => limits,
    isEnabled: () => this.isEnabled,
    limitCode: 'remote_desktop_session_limit',
    limitMessages: {
      target: 'You have reached your limit of sessions on this remote desktop.',
      user: 'You have reached your limit of open remote desktops.',
      total: 'Rebroid has reached its limit of open remote desktops.',
    },
    onMint: (outcome) => this.metrics.mint(outcome),
    closeSocket: closeConsoleSocket,
  });
  private readonly attempts = new RemoteDesktopAttempts();
  /** The files of every terminal that is open. */
  private readonly files = new Map<RemoteDesktopSession, SshFiles>();
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly rows: RemoteDesktopsRepository,
    private readonly identities: RemoteDesktopIdentities,
    private readonly access: RemoteDesktopAccessClient,
    private readonly metrics: RemoteDesktopMetrics,
    @Inject(STREAM_RELAY)
    private readonly relay: Pick<StreamRelayPort, 'installed' | 'openRemote'>,
    @Inject(SAVED_SIGN_INS)
    private readonly signIns: Pick<SavedSignInsPort, 'open'>,
  ) {}

  onModuleInit() {
    this.unsubscribe = this.features.subscribe(() => {
      if (!this.isEnabled) this.sessions.closeAll('revoked');
    });
  }

  onModuleDestroy() {
    this.unsubscribe?.();
  }

  async beforeApplicationShutdown() {
    await this.sessions.shutdown();
  }

  private get isEnabled() {
    return this.features.isEnabled(REMOTE_DESKTOPS_FEATURE);
  }

  // ---- mint ----

  /** Gives the caller a single-use session on a remote desktop. */
  mint(
    caller: Caller,
    desktopId: string,
    { accountSessionId, askSignIn }: CreateRemoteDesktopSession,
  ): Promise<RemoteDesktopSessionView> {
    const { userId } = caller;
    return this.sessions.mint(userId, async (attempt) => {
      const asked = await this.rows.findVisible(caller, desktopId);
      if (!asked) throw remoteDesktopNotFound();
      // The browser signs in to RDP itself, so it gets the caller's own sign-in.
      const signIn =
        asked.protocol === 'rdp' && !askSignIn
          ? await this.signIns.open(userId, asked)
          : null;
      const row = await this.rows.findVisible(caller, desktopId);
      // The sign-in is for the computer that was asked for. From here on nothing waits, so whatever changes later ends the stored session.
      if (!row || !isSameEndpoint(asked, row)) throw remoteDesktopNotFound();
      if (!this.relay.installed) {
        this.metrics.mint('unavailable');
        throw remoteDesktopUnavailable();
      }
      attempt.assertAllowed();
      if (!this.attempts.allows(userId, row)) {
        this.metrics.mint('rate_limited');
        throw tooManyAttempts();
      }
      const { ownerUserId, protocol } = row;
      const { id, admitBy } = attempt.store({
        id: randomUUID(),
        targetKey: targetKeyOf(userId, desktopId),
        userId,
        accountSessionId,
        desktopId,
        ownerUserId,
        protocol,
        askSignIn,
      });
      this.attempts.started(userId);
      return {
        sessionId: id,
        protocol,
        path: `${remoteDesktopSessionsPath}/${id}`,
        expiresAt: new Date(admitBy).toISOString(),
        signIn: browserSignInOf(signIn),
      };
    });
  }

  // ---- the browser's connection ----

  /**
   * Admits a browser to a session, or says why not. Unknown, expired, used
   * and refused sessions all look the same, and the first browser uses a
   * session up, whatever comes of it.
   */
  async admit(
    id: string,
    credentials: BrowserCredentials,
  ): Promise<AdmittedRemoteDesktop | RefusedRemoteDesktop> {
    const claimed = this.sessions.claim(id);
    if (!claimed) {
      this.metrics.admission('unknown', 'refused');
      return { refused: 'denied' };
    }
    const { session } = claimed;
    const answer = this.isEnabled
      ? await this.access.check(session, credentials)
      : { state: 'refused' as const };
    if (answer.state === 'granted' && this.isEnabled)
      return { ...claimed, credentials };
    this.release(session);
    const isUnverified = answer.state === 'unreachable';
    this.metrics.admission(
      session.protocol,
      isUnverified ? 'unverified' : 'refused',
    );
    return { refused: isUnverified ? 'unverified' : 'denied' };
  }

  /** Forgets a session: one that ended, or was admitted and will not be connected. */
  release(session: RemoteDesktopSession) {
    this.files.delete(session);
    this.sessions.release(session);
  }

  /** Serves an admitted session on its upgraded socket until it ends, then closes the socket with the reason. Never rejects. */
  async connect(
    socket: WebSocket,
    admitted: AdmittedRemoteDesktop,
  ): Promise<void> {
    const { session, controller } = admitted;
    const { signal } = controller;
    // An error after the close frame must not end the process.
    socket.on('error', () => undefined);
    const exchange = startExchange(session.protocol, socket, signal);
    let reason: ConsoleCloseReason;
    try {
      reason = await this.open(socket, admitted, exchange);
    } catch (error) {
      reason = signal.aborted ? reasonOfSignal(signal) : 'upstream_failed';
      if (!signal.aborted)
        this.logger.warn(
          `Could not open a session on remote desktop ${session.desktopId}: ${getErrorMessage(error)}`,
        );
    }
    exchange.end();
    this.release(session);
    closeConsoleSocket(socket, reason);
  }

  private async open(
    socket: WebSocket,
    admitted: AdmittedRemoteDesktop,
    exchange: RemoteDesktopExchange,
  ): Promise<ConsoleCloseReason> {
    const { session, credentials, controller } = admitted;
    const row = await this.rows.find(session.desktopId);
    controller.signal.throwIfAborted();
    const refuse = (
      reason: ConsoleCloseReason,
      outcome: 'refused' | 'limit',
    ) => {
      this.metrics.admission(session.protocol, outcome);
      return reason;
    };
    // Changed or deleted since the mint.
    if (!this.isEnabled || row?.protocol !== session.protocol)
      return refuse('revoked', 'refused');
    const monitor = this.sessions.open(admitted, socket, session, (signal) =>
      this.access.check(session, credentials, signal),
    );
    if (!monitor) return refuse('limit', 'limit');
    this.metrics.admission(session.protocol, 'admitted');
    // Each protocol has deadlines of its own, longer than the monitor's: a person may be typing.
    monitor.startStreaming();
    try {
      return await this.serve(row, admitted, monitor, exchange);
    } finally {
      monitor.dispose();
    }
  }

  /** Runs an open session on the computer of a row, and counts and logs it. */
  private async serve(
    row: RemoteDesktop,
    { session, controller: { signal } }: AdmittedRemoteDesktop,
    { onInput, onDrained }: ConsoleMonitor,
    exchange: RemoteDesktopExchange,
  ): Promise<ConsoleCloseReason> {
    const { userId, desktopId, protocol } = session;
    // Not the id of the session, which opens it.
    const details = { connectionId: randomUUID(), desktopId, userId, protocol };
    const startedAt = Date.now();
    const traffic = { to_browser: 0, to_guest: 0 };
    let established = false;
    let relayFailed = false;
    let reason: ConsoleCloseReason = 'upstream_failed';
    this.metrics.opened(protocol);
    try {
      reason = await exchange.serve({
        open: async (within) => {
          try {
            return await this.relay.openRemote(row.host, row.port, within);
          } catch (error) {
            relayFailed = isRelayDown(error);
            throw failureOf(error);
          }
        },
        identity: this.identities.of(row),
        settings: readRemoteDesktopOptions(row.options),
        signIn: () =>
          session.askSignIn
            ? Promise.resolve(null)
            : this.signIns.open(userId, row),
        onInput,
        onDrained,
        onFiles: (files) => this.files.set(session, files),
        onEstablished: () => {
          established = true;
          this.attempts.opened(userId, row);
          this.logger.log({ event: 'remote-desktop.open', ...details });
          void this.markOpened(desktopId);
        },
        onBytes: (direction: RemoteDesktopDirection, bytes: number) => {
          traffic[direction] += bytes;
          this.metrics.transferred(protocol, direction, bytes);
        },
      });
      // Closed, silent and speaking something else are one answer, or this would be a port scanner.
      if (reason === 'upstream_failed' && !established && !relayFailed)
        reason = 'remote_target_unreachable';
    } catch (error) {
      if (!signal.aborted) throw error;
      reason = reasonOfSignal(signal);
    } finally {
      if (!established) this.attempts.notOpened(userId, row, reason);
      this.metrics.closed(protocol, reason);
      this.logger.log({
        event: 'remote-desktop.close',
        ...details,
        outcome: reason,
        established,
        durationMs: Date.now() - startedAt,
        bytesToBrowser: traffic.to_browser,
        bytesToGuest: traffic.to_guest,
      });
    }
    return reason;
  }

  private async markOpened(desktopId: string) {
    try {
      await this.rows.markOpened(desktopId, new Date());
    } catch (error) {
      this.logger.warn(
        `Could not note that remote desktop ${desktopId} was opened: ${getErrorMessage(error)}`,
      );
    }
  }

  /** The files behind an open terminal of the caller. */
  filesOf(caller: Caller, desktopId: string, sessionId: string): SshFiles {
    for (const [session, files] of this.files) {
      if (
        session.id === sessionId &&
        session.desktopId === desktopId &&
        session.userId === caller.userId
      )
        return files;
    }
    throw remoteSessionNotOpen();
  }

  // ---- what ends a session ----

  /** How many sessions are open or opening. */
  countActive(): number {
    return this.sessions.list().filter(({ admitted }) => admitted).length;
  }

  /** The entry names another computer now, or is gone. With `revoked` no browser connects again by itself and sends what was typed for the old one. */
  closeForDesktop(desktopId: string) {
    this.sessions.closeWhere(
      (session) => session.desktopId === desktopId,
      'revoked',
    );
  }

  /** Ends the sessions of these accounts, unopened ones included. Returns how many. */
  revokeForUsers(userIds: readonly string[]): number {
    return this.sessions.revokeForUsers(userIds);
  }

  /** Ends every session and waits until they are gone. */
  async closeAll() {
    this.sessions.closeAll('revoked');
    await waitForConsolesToEnd(() => this.countActive() === 0);
  }
}
