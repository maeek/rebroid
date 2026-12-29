import type { WebSocket } from '@fastify/websocket';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CreateWorkspaceStream,
  WorkspaceStream,
} from '@rebroid/core/contracts/container-workspace-streams';
import { randomUUID } from 'node:crypto';
import { getErrorMessage } from '../../common/error-message';
import { waitForOperation } from '../../common/wait-for-operation';
import {
  type ConsoleCloseReason,
  reasonOfSignal,
} from '../../console-sessions/console-close-reasons';
import type { ConsoleMonitor } from '../../console-sessions/console-session-monitor';
import {
  type ClaimedConsole,
  ConsoleSessions,
} from '../../console-sessions/console-sessions';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import {
  type WorkspaceChange,
  WorkspaceChanges,
} from '../lifecycle/workspace-changes';
import { type Caller, canSeeWorkspace } from '../scope/caller';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceStreamAccessClient } from './workspace-stream-access.client';
import {
  streamControlRequired,
  streamTicketRefused,
  streamUploadsOff,
  workspaceRelayUnavailable,
} from './workspace-stream-errors';
import {
  type StreamDirection,
  WorkspaceStreamMetrics,
} from './workspace-stream-metrics';
import { WorkspaceScreenHolds } from './workspace-screen-holds';
import { runStreamPipe } from './workspace-stream-pipe';
import {
  endReasonOf,
  sandboxedOrigin,
  type StreamSession,
  type StreamSessionData,
} from './workspace-stream-session';
import { WorkspaceStreamTargets } from './workspace-stream-targets';
import { digestOfTicket, newStreamSecret } from './workspace-stream-ticket';
import { WorkspaceStreamTokens } from './workspace-stream-tokens';
import { WorkspaceStreamTurns } from './workspace-stream-turns';
import {
  type StreamUpload,
  WorkspaceStreamUploads,
} from './workspace-stream-uploads';

const limits = { maxPerTarget: 4, maxPerUser: 4, maxSessions: 64 };
const lifetimeMs = 12 * 3_600_000;
/** How often an open stream says that somebody watches its workspace. */
const viewedEveryMs = 30_000;
/** Requests that may wait for the end of one stream. Its page needs one. */
const maxFollowers = 4;

/** What a request on a stream's route shows: the ticket, or null without a well-formed one, and the workspace in its path. */
interface StreamRequest {
  ticket: string | null;
  workspaceId: string;
}

/**
 * Closes the browser's connection the one way it ever closes. The Selkies
 * client takes this for a refused token and does not connect again by itself:
 * the page around it does, and hears the reason from the `session` route.
 */
const closeStream = (socket: WebSocket) => {
  if (socket.readyState === 1) socket.close(4001, 'Invalid Token');
  // While it is paused it would not notice that the browser closes its end.
  socket.resume();
};

/**
 * The streams of container workspaces: a ticket for each, the browser's
 * WebSocket that opens it, the pipe to the workspace through the stream relay,
 * and every way it ends. Tickets and streams live in memory only.
 */
@Injectable()
export class WorkspaceStreamsService
  implements OnModuleInit, OnModuleDestroy, BeforeApplicationShutdown
{
  private readonly logger = new Logger(WorkspaceStreamsService.name);
  private readonly sessions = new ConsoleSessions<StreamSessionData>({
    limits: () => ({ ...limits, idleMs: this.idleMs || null, lifetimeMs }),
    isEnabled: () => this.isEnabled,
    limitCode: 'workspace_session_limit',
    limitMessages: {
      target: 'The container has reached its limit of open screens.',
      user: 'You have reached your limit of open container screens.',
      total: 'Rebroid has reached its limit of open container screens.',
    },
    onMint: (outcome) => this.metrics.mint(outcome),
    closeSocket: closeStream,
  });
  /** The uploads of each open stream, by the id of its session. */
  private readonly uploads = new Map<string, WorkspaceStreamUploads>();
  private readonly turns = new WorkspaceStreamTurns();
  /** An idle workspace stops after the same time without a viewer. 0 is never. */
  private readonly idleMs: number;
  private stops: (() => void)[] = [];

  constructor(
    config: ConfigService,
    private readonly features: FeatureFlagsService,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly changes: WorkspaceChanges,
    private readonly targets: WorkspaceStreamTargets,
    private readonly access: WorkspaceStreamAccessClient,
    private readonly tokens: WorkspaceStreamTokens,
    private readonly holds: WorkspaceScreenHolds,
    private readonly metrics: WorkspaceStreamMetrics,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {
    this.idleMs =
      config.getOrThrow<number>('app.containerWorkspaces.idleMinutes') * 60_000;
  }

  onModuleInit() {
    this.stops = [
      this.changes.subscribe((change) => this.follow(change)),
      this.features.subscribe(() => {
        if (!this.isEnabled) this.closeAll('revoked');
      }),
    ];
  }

  onModuleDestroy() {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  async beforeApplicationShutdown() {
    this.closeAll('closed');
    await this.sessions.shutdown();
  }

  private get isEnabled() {
    return this.features.isEnabled(CONTAINER_WORKSPACES_FEATURE);
  }

  // ---- tickets ----

  /** Gives the caller a ticket for one stream of a running workspace. */
  mint(
    caller: Caller,
    id: string,
    { accountSessionId, rights }: CreateWorkspaceStream,
  ): Promise<WorkspaceStream> {
    return this.sessions.mint(caller.userId, async (attempt) => {
      const run = await this.targets.forCaller(caller, id);
      if (!this.relay.installed) throw workspaceRelayUnavailable();
      const ticket = newStreamSecret();
      const { admitBy } = attempt.store({
        id: digestOfTicket(ticket),
        targetKey: run.workspaceId,
        userId: caller.userId,
        scope: caller.scope,
        ...run,
        accountSessionId,
        rights,
        ended: new AbortController(),
        followers: 0,
      });
      return {
        ticket,
        path: `/w/${run.workspaceId}/`,
        expiresAt: new Date(admitBy).toISOString(),
        offers: run.offers,
      };
    });
  }

  /** The stream of a ticket, while it is open or can still be opened. */
  private find({ ticket, workspaceId }: StreamRequest): StreamSession | null {
    if (!ticket || !this.isEnabled) return null;
    const id = digestOfTicket(ticket);
    const session = this.sessions.list().find((known) => known.id === id);
    if (session?.workspaceId !== workspaceId || session.ended.signal.aborted)
      return null;
    return session.admitted || Date.now() < session.admitBy ? session : null;
  }

  // ---- the stream ----

  /**
   * Serves a browser's WebSocket until its stream ends, and closes it. A
   * ticket is used up by its first connection, whatever comes of it, and the
   * browser cannot tell why it was refused. Never rejects.
   */
  async serve(
    socket: WebSocket,
    { ticket, workspaceId }: StreamRequest,
    origin: string | undefined,
  ): Promise<void> {
    // What the browser sends first waits for the workspace.
    socket.pause();
    // An error after the close frame must not end the process.
    socket.on('error', () => undefined);
    const claimed = ticket ? this.sessions.claim(digestOfTicket(ticket)) : null;
    if (!claimed) {
      this.metrics.closed('denied', false);
      closeStream(socket);
      return;
    }
    const { session, controller } = claimed;
    const { signal } = controller;
    const token = newStreamSecret();
    const stream = { id: randomUUID(), openedAt: 0 };
    let monitor: ConsoleMonitor | null = null;
    let reason: ConsoleCloseReason;
    try {
      if (!this.isEnabled) reason = 'revoked';
      else if (
        session.workspaceId !== workspaceId ||
        origin !== sandboxedOrigin
      )
        reason = 'denied';
      else {
        monitor = this.sessions.open(claimed, socket, session, (recheck) =>
          this.access.check(session, recheck),
        );
        reason = monitor
          ? await this.show(claimed, socket, monitor, token, () => {
              stream.openedAt = Date.now();
              this.onOpened(session, stream.id);
            })
          : 'limit';
      }
    } catch (error) {
      reason = signal.aborted ? reasonOfSignal(signal) : 'upstream_failed';
      if (!signal.aborted)
        this.logger.warn(
          `Could not open a stream of container workspace ${session.workspaceId}: ${getErrorMessage(error)}`,
        );
    }
    monitor?.dispose();
    this.sessions.release(session);
    session.ended.abort(reason);
    closeStream(socket);
    this.metrics.closed(reason, stream.openedAt > 0);
    if (stream.openedAt)
      this.logger.log({
        event: 'container-workspace.stream.close',
        streamId: stream.id,
        workspaceId: session.workspaceId,
        userId: session.userId,
        outcome: reason,
        durationMs: Date.now() - stream.openedAt,
      });
    await this.tokens.withdraw(
      session.workspaceId,
      token,
      reason === 'machine_stopped',
    );
  }

  /** Checks a claimed ticket and copies its stream until that ends. Fails when the signal aborts before it is open. */
  private async show(
    { session, controller: { signal } }: ClaimedConsole<StreamSessionData>,
    socket: WebSocket,
    monitor: ConsoleMonitor,
    token: string,
    onOpened: () => void,
  ): Promise<ConsoleCloseReason> {
    const { workspaceId, rights } = session;
    const access = await this.access.check(session, signal);
    signal.throwIfAborted();
    if (access.state === 'refused') return 'denied';
    if (access.state === 'unreachable') return 'unverified';
    // The workspace may have started again since the ticket was given.
    const target = await waitForOperation(
      this.targets.forSession(session),
      signal,
    );
    if (typeof target === 'string') return target;
    await this.tokens.admit(workspaceId, target, token, rights, signal);
    await this.turns.take(workspaceId, signal);
    const workspace = await this.relay.openWorkspaceStream(
      target.address,
      token,
      signal,
    );
    const onBytes = (direction: StreamDirection, bytes: number) =>
      this.metrics.transferred(direction, bytes);
    monitor.startStreaming();
    onOpened();
    this.uploads.set(
      session.id,
      new WorkspaceStreamUploads(
        this.relay,
        target.address,
        token,
        signal,
        (bytes) => {
          monitor.onInput();
          onBytes('to_workspace', bytes);
        },
        session.servesHome,
      ),
    );
    void this.markViewed(workspaceId);
    const viewing = setInterval(
      () => void this.markViewed(workspaceId),
      viewedEveryMs,
    );
    try {
      return await runStreamPipe({
        browser: socket,
        workspace,
        signal,
        gate: this.holds.gateFor(workspaceId),
        onInput: monitor.onInput,
        onBytes,
        onDrained: monitor.onDrained,
        onPaused: (durationMs) => this.metrics.paused(durationMs),
      });
    } finally {
      clearInterval(viewing);
      this.uploads.delete(session.id);
      void this.markViewed(workspaceId);
    }
  }

  private onOpened(
    { workspaceId, userId, rights }: StreamSession,
    streamId: string,
  ) {
    this.metrics.opened();
    this.logger.log({
      event: 'container-workspace.stream.open',
      streamId,
      workspaceId,
      userId,
      control: rights.control,
    });
  }

  /** Keeps the workspace from stopping because nobody watches it. */
  private async markViewed(workspaceId: string) {
    try {
      await this.workspaces.markViewed(workspaceId);
    } catch (error) {
      this.logger.warn(
        `Could not note that container workspace ${workspaceId} is watched: ${getErrorMessage(error)}`,
      );
    }
  }

  // ---- beside the stream ----

  /**
   * Calls the listener once when the stream of the ticket ends, or the ticket
   * is no longer good for one. Returns how to stop listening, or null when the
   * ticket has no stream.
   */
  onEnd(
    request: StreamRequest,
    listener: (reason: string) => void,
  ): (() => void) | null {
    const session = this.find(request);
    if (!session || session.followers >= maxFollowers) return null;
    session.followers += 1;
    const { signal } = session.ended;
    const unused = setTimeout(() => {
      if (!session.admitted) session.ended.abort('expired');
    }, session.admitBy - Date.now());
    let isListening = true;
    const stop = () => {
      if (!isListening) return;
      isListening = false;
      clearTimeout(unused);
      signal.removeEventListener('abort', tell);
      session.followers -= 1;
    };
    const tell = () => {
      stop();
      listener(endReasonOf(signal));
    };
    signal.addEventListener('abort', tell, { once: true });
    return stop;
  }

  /** Puts a file into the workspace of an open stream. Fails with an HttpException. */
  async upload(request: StreamRequest, upload: StreamUpload) {
    const session = this.find(request);
    const uploads = session && this.uploads.get(session.id);
    if (!uploads) throw streamTicketRefused();
    if (!session.rights.control) throw streamControlRequired();
    if (!session.offers.uploads) throw streamUploadsOff();
    await uploads.send(upload);
  }

  // ---- what ends a stream ----

  /** Ends the streams of these accounts and refuses their tickets. Returns how many. */
  revokeForUsers(userIds: readonly string[]): number {
    const users = new Set(userIds);
    this.endUnopened(({ userId }) => users.has(userId), 'revoked');
    return this.sessions.revokeForUsers(userIds);
  }

  private closeAll(reason: ConsoleCloseReason) {
    this.endUnopened(() => true, reason);
    this.sessions.closeAll(reason);
  }

  private follow(change: WorkspaceChange) {
    if (change.kind === 'removed') {
      this.turns.forget(change.id);
      this.closeOf(change.id, 'machine_stopped');
      return;
    }
    const { id, ownerUserId, state } = change.workspace;
    // `unknown` is an engine that does not answer, which says nothing about the container.
    if (state !== 'running' && state !== 'unknown')
      this.closeOf(id, 'machine_stopped');
    else
      this.closeOf(
        id,
        'revoked',
        (session) => !canSeeWorkspace(session, ownerUserId),
      );
  }

  private closeOf(
    workspaceId: string,
    reason: ConsoleCloseReason,
    isMeant: (session: StreamSession) => boolean = () => true,
  ) {
    const match = (session: StreamSession) =>
      session.workspaceId === workspaceId && isMeant(session);
    this.endUnopened(match, reason);
    this.sessions.closeWhere(match, reason);
  }

  /** Tells who follows a ticket that it is no longer good. An opened stream tells of its own end. */
  private endUnopened(
    match: (session: StreamSession) => boolean,
    reason: ConsoleCloseReason,
  ) {
    for (const session of this.sessions.list())
      if (!session.admitted && match(session)) session.ended.abort(reason);
  }
}
