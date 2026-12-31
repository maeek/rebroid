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
  type RemoteDesktopAttempts,
  type RemoteDesktopCheck,
  type RemoteDesktopSession as RemoteDesktopSessionView,
} from '@rebroid/core/contracts/remote-desktops';
import { randomUUID } from 'node:crypto';
import type { BrowserCredentials } from '../../browser-access/browser-credentials';
import { getErrorMessage } from '../../common/error-message';
import {
  closeConsoleSocket,
  type ConsoleCloseReason,
} from '../../console-sessions/console-close-reasons';
import {
  type AdmittedConsole,
  ConsoleSessions,
  type RunningConsole,
  waitForConsolesToEnd,
} from '../../console-sessions/console-sessions';
import { RemoteComputers } from '../../console-sessions/remote-computers';
import {
  type RemoteExchange,
  startRemoteExchange,
} from '../../console-sessions/remote-exchange';
import { remoteFailureOf } from '../../console-sessions/remote-failure';
import type { RefusedSession } from '../../console-sessions/session-websocket';
import type { SshFiles } from '../../console-sessions/ssh/ssh-files';
import { consolePolicyOf } from '../../console-sessions/vnc/console-session-policy';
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
import { RemoteDesktopMetrics } from './remote-desktop-metrics';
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

/** What a failed connection tells the browser: why, and never which address a name has. */
const failureOf = (error: unknown): unknown =>
  (error instanceof StreamRelayError ? remoteFailureOf(error) : null) ?? error;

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
    onAdmission: (session, outcome) =>
      this.metrics.admission(session?.protocol ?? 'unknown', outcome),
    onRelease: (session) => this.computers.release(session),
    closeSocket: closeConsoleSocket,
  });
  private readonly computers = new RemoteComputers<RemoteDesktopSession>(
    isRelayDown,
  );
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
      if (!this.computers.allows(userId, row)) {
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
      this.computers.started(userId);
      return {
        sessionId: id,
        protocol,
        path: `${remoteDesktopSessionsPath}/${id}`,
        expiresAt: new Date(admitBy).toISOString(),
        signIn: browserSignInOf(signIn),
      };
    });
  }

  // ---- diagnostics ----

  /** The caller's last connections to the computer of a remote desktop. */
  async attemptsOf(
    caller: Caller,
    desktopId: string,
  ): Promise<RemoteDesktopAttempts> {
    const row = await this.rows.findVisible(caller, desktopId);
    if (!row) throw remoteDesktopNotFound();
    return { attempts: this.computers.recentAttempts(caller.userId, row) };
  }

  /** Finds out how far a session would get. */
  async check(caller: Caller, desktopId: string): Promise<RemoteDesktopCheck> {
    const { userId } = caller;
    const row = await this.rows.findVisible(caller, desktopId);
    if (!row) throw remoteDesktopNotFound();
    if (!this.relay.installed) throw remoteDesktopUnavailable();
    if (!this.computers.allows(userId, row)) throw tooManyAttempts();
    try {
      return await this.computers.check(userId, row, {
        protocol: row.protocol,
        host: row.host,
        open: (within) => this.openComputer(row, within),
        identity: this.identities.of(row),
      });
    } catch (error) {
      throw isRelayDown(error) ? remoteDesktopUnavailable() : error;
    }
  }

  /** Connects through the relay. Fails with a `ConsoleFailure` when it is known why. */
  private async openComputer(
    { protocol, host, port }: RemoteDesktop,
    signal: AbortSignal,
  ) {
    try {
      return await this.relay.openRemote(host, port, signal, protocol);
    } catch (error) {
      throw failureOf(error);
    }
  }

  // ---- the browser's connection ----

  /** Admits a browser to a session, or says why not. */
  admit(
    id: string,
    credentials: BrowserCredentials,
  ): Promise<AdmittedConsole<RemoteDesktopSessionData> | RefusedSession> {
    return this.sessions.admit(id, (session, signal) =>
      this.access.check(session, credentials, signal),
    );
  }

  /** Forgets a session that was admitted and will not be connected. */
  release(session: RemoteDesktopSession) {
    this.sessions.release(session);
  }

  /** Serves an admitted session on its upgraded socket until it ends. Never rejects. */
  async connect(
    socket: WebSocket,
    admitted: AdmittedConsole<RemoteDesktopSessionData>,
  ): Promise<void> {
    const { session } = admitted;
    const { userId, desktopId, protocol } = session;
    const exchange = startRemoteExchange(
      protocol,
      socket,
      admitted.controller.signal,
    );
    // Not the id of the session, which opens it.
    const details = { connectionId: randomUUID(), desktopId, userId, protocol };
    await this.sessions.serve(admitted, socket, {
      exchange,
      prepare: async () => {
        const row = await this.rows.find(desktopId);
        // Changed or deleted since the mint.
        if (!this.isEnabled || row?.protocol !== protocol) return 'revoked';
        return (console) => {
          this.metrics.opened(protocol);
          return this.serve(row, session, exchange, {
            ...console,
            onEstablished: () => {
              console.onEstablished();
              this.logger.log({ event: 'remote-desktop.open', ...details });
              void this.markOpened(desktopId);
            },
            onBytes: (direction, bytes) => {
              console.onBytes(direction, bytes);
              this.metrics.transferred(protocol, direction, bytes);
            },
          });
        };
      },
      failureOf: (error) => {
        this.logger.warn(
          `Could not open a session on remote desktop ${desktopId}: ${getErrorMessage(error)}`,
        );
        return 'upstream_failed';
      },
      onEnd: (reason, served) => {
        if (!served) return;
        this.metrics.closed(protocol, reason);
        this.logger.log({
          event: 'remote-desktop.close',
          ...details,
          outcome: reason,
          ...served,
        });
      },
    });
  }

  /** Runs an open session on the computer of a row. */
  private serve(
    row: RemoteDesktop,
    session: RemoteDesktopSession,
    exchange: RemoteExchange,
    { onInput, onDrained, onEstablished, onBytes }: RunningConsole,
  ): Promise<ConsoleCloseReason> {
    const settings = readRemoteDesktopOptions(row.options);
    const isInteractive = !settings.viewOnly;
    return this.computers.serve(session, row, exchange, {
      open: (within) => this.openComputer(row, within),
      identity: this.identities.of(row),
      settings,
      signIn: () => this.signIns.open(session.userId, row),
      policy: () =>
        consolePolicyOf({ control: isInteractive, clipboard: isInteractive }),
      onInput,
      onDrained,
      onEstablished,
      onBytes,
    });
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
    return this.computers.filesOf(
      caller.userId,
      sessionId,
      (session) => session.desktopId === desktopId,
    );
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
