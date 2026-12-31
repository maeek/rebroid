import type { WebSocket } from '@fastify/websocket';
import { ForbiddenException, HttpException } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { errorBody } from '../common/errors/error-body';
import type { OrchestratorErrorCode } from '../common/errors/error-codes';
import {
  reasonOfSignal,
  type ConsoleCloseReason,
} from './console-close-reasons';
import {
  consoleRecheckMs,
  consoleSetupMs,
  consoleUnverifiedMs,
  monitorConsoleSession,
  type CloseConsoleSocket,
  type ConsoleAccessCheck,
  type ConsoleAccount,
  type ConsoleMonitor,
  type ReauthorizeConsole,
} from './console-session-monitor';
import {
  ConsoleSessionStore,
  type ConsoleLimit,
  type ConsoleLimits,
  type ConsoleSession,
  type ConsoleSessionData,
} from './console-session.store';
import type { RemoteExchange } from './remote-exchange';
import type { RefusedSession } from './session-websocket';
import type { ConsoleDirection } from './vnc/console-pipe';

const shutdownWaitMs = 10_000;

/** Waits until consoles that were told to end are gone, but not for ever: a shutdown goes on after 10 seconds. */
export const waitForConsolesToEnd = async (haveEnded: () => boolean) => {
  const deadline = performance.now() + shutdownWaitMs;
  while (!haveEnded() && performance.now() < deadline) await delay(50);
};

export interface ConsoleSessionLimits extends ConsoleLimits {
  /** Null is no limit, here and below. */
  idleMs: number | null;
  lifetimeMs: number | null;
}

/** How a browser's try to open a session went. */
export type ConsoleAdmission = 'admitted' | 'refused' | 'unverified' | 'limit';

/** What a kind of console brings to its sessions. */
export interface ConsoleSessionsOptions<S extends ConsoleSessionData> {
  /** Read for every mint and every console that opens, so a changed setting applies at once. */
  limits(): ConsoleSessionLimits;
  /** Whether the kind is turned on. A mint that ends while it is off is refused like a revoked one. */
  isEnabled(): boolean;
  /** The code and texts of the 429 for a reached limit. */
  limitCode: OrchestratorErrorCode;
  limitMessages: Readonly<Record<ConsoleLimit, string>>;
  /** How a mint ended that got past the kind's own checks. */
  onMint(outcome: 'minted' | 'revoked' | 'limit'): void;
  /** Whether a browser's console opened, and why not. Null is a session that does not exist. */
  onAdmission?(
    session: ConsoleSession<S> | null,
    outcome: ConsoleAdmission,
  ): void;
  /** Lets go of what the kind keeps for a session that a browser took. */
  onRelease?(session: ConsoleSession<S>): void;
  closeSocket: CloseConsoleSocket;
}

/** One request for a session, while the kind checks whether it may have one. */
export interface ConsoleMintAttempt<S extends ConsoleSessionData> {
  /** Refuses with 403 when the user's consoles were revoked since the attempt began. */
  assertAllowed(): void;
  /** Stores the session. Refuses as `assertAllowed` does, and with 429 over a limit. */
  store(input: S): ConsoleSession<S>;
}

/** A session that a browser took, and what ends it: aborting with a close reason. */
interface ClaimedConsole<S extends ConsoleSessionData> {
  session: ConsoleSession<S>;
  controller: AbortController;
}

/** A claimed session with who opens it, and how to ask again whether they may. */
export interface AdmittedConsole<
  S extends ConsoleSessionData,
> extends ClaimedConsole<S> {
  account: ConsoleAccount;
  reauthorize: ReauthorizeConsole;
}

/** What an open console tells its session while it runs. */
export interface RunningConsole {
  signal: AbortSignal;
  onInput: () => void;
  /** The browser took bytes that were waiting for it. */
  onDrained: () => void;
  onEstablished: () => void;
  onBytes: (direction: ConsoleDirection, bytes: number) => void;
}

/** Opens what the session is for and serves it. Resolves with why it ended, or rejects. */
type RunConsole = (console: RunningConsole) => Promise<ConsoleCloseReason>;

/** How an opened console went, as the kinds log it. */
interface ServedConsole {
  established: boolean;
  durationMs: number;
  bytesToBrowser: number;
  bytesToGuest: number;
}

/** What a kind does for one console. */
interface ServeConsoleOptions {
  /**
   * The talk with the browser before the console opens, which is told how it
   * ends. It has deadlines of its own, longer than the setup timeout: a person
   * may be typing.
   */
  exchange?: RemoteExchange | null;
  /** The kind's last checks. Answers why the console may not open, or what runs it. */
  prepare(signal: AbortSignal): Promise<ConsoleCloseReason | RunConsole>;
  /** The close reason for a failure that nothing asked for. */
  failureOf(error: unknown): ConsoleCloseReason;
  /** Once, when the socket is closed. Null is a console that never opened. */
  onEnd(reason: ConsoleCloseReason, served: ServedConsole | null): void;
}

interface OpenedConsole {
  monitor: ConsoleMonitor;
  console: RunningConsole;
  served(): ServedConsole;
}

interface MintInFlight {
  userId: string;
  revoked: boolean;
}

/**
 * The console sessions of one kind: how many there may be, that each opens
 * once, their life from the browser's connection to the closed socket, and
 * every way to end them. What a session opens, who may open it and what goes
 * over its socket is the kind's own. Sessions live in memory only.
 */
export class ConsoleSessions<S extends ConsoleSessionData> {
  private readonly store = new ConsoleSessionStore<S>();
  /** Claimed sessions; aborting a controller with a close reason ends its console. */
  private readonly active = new Map<ConsoleSession<S>, AbortController>();
  /** Mints between the kind's first check and the stored session; a revocation in that window refuses the mint. */
  private readonly minting = new Set<MintInFlight>();

  constructor(private readonly options: ConsoleSessionsOptions<S>) {}

  // ---- mint ----

  /** Runs the kind's checks for a new session. They end with `attempt.store`. */
  async mint<T>(
    userId: string,
    prepare: (attempt: ConsoleMintAttempt<S>) => Promise<T>,
  ): Promise<T> {
    const inFlight: MintInFlight = { userId, revoked: false };
    this.minting.add(inFlight);
    const assertAllowed = () => this.assertAllowed(inFlight);
    try {
      return await prepare({
        assertAllowed,
        store: (input) => {
          assertAllowed();
          return this.storeSession(input);
        },
      });
    } finally {
      this.minting.delete(inFlight);
    }
  }

  private assertAllowed(inFlight: MintInFlight) {
    if (!inFlight.revoked && this.options.isEnabled()) return;
    this.options.onMint('revoked');
    throw new ForbiddenException(
      errorBody('forbidden', 'Console access was revoked.', {
        statusCode: 403,
      }),
    );
  }

  private storeSession(input: S): ConsoleSession<S> {
    const { limits, limitCode, limitMessages, onMint } = this.options;
    const minted = this.store.mint(input, limits(), Date.now());
    if ('limit' in minted) {
      onMint('limit');
      throw new HttpException(
        errorBody(limitCode, limitMessages[minted.limit], { statusCode: 429 }),
        429,
      );
    }
    onMint('minted');
    return minted.session;
  }

  // ---- the browser's connection ----

  /**
   * Takes a session for a browser, once. Unknown, expired and used sessions
   * are all null, and the kind must make a refused one look the same. From
   * here on every way a console ends reaches the session through its
   * controller, until `release`.
   */
  claim(id: string): ClaimedConsole<S> | null {
    const session = this.store.claim(id, Date.now());
    if (!session) return null;
    const controller = new AbortController();
    this.active.set(session, controller);
    return { session, controller };
  }

  /**
   * Admits a browser to a session, or says why not. Unknown, expired, used and
   * refused sessions all look the same. The session is taken before `check`
   * asks about the browser, so it is admitted at most once, and a refusal ends
   * it, also when the web app could not be reached.
   */
  async admit(
    id: string,
    check: (
      session: ConsoleSession<S>,
      signal?: AbortSignal,
    ) => Promise<ConsoleAccessCheck>,
  ): Promise<AdmittedConsole<S> | RefusedSession> {
    const claimed = this.claim(id);
    if (!claimed) {
      this.options.onAdmission?.(null, 'refused');
      return { refused: 'denied' };
    }
    const { session } = claimed;
    const answer: ConsoleAccessCheck = this.options.isEnabled()
      ? await check(session)
      : { state: 'refused' };
    if (
      answer.state === 'granted' &&
      answer.identity.userId === session.userId &&
      this.options.isEnabled()
    ) {
      return {
        ...claimed,
        account: answer.identity,
        reauthorize: (signal) => check(session, signal),
      };
    }
    this.release(session);
    const isUnverified = answer.state === 'unreachable';
    this.options.onAdmission?.(
      session,
      isUnverified ? 'unverified' : 'refused',
    );
    return { refused: isUnverified ? 'unverified' : 'denied' };
  }

  /**
   * Serves a session on its socket until it ends, then forgets it and closes
   * the socket with the reason, which it resolves with. Until the console is
   * open, what ended the session goes before what the kind says. Never rejects.
   */
  async serve(
    admitted: AdmittedConsole<S>,
    socket: WebSocket,
    { exchange, prepare, failureOf, onEnd }: ServeConsoleOptions,
  ): Promise<ConsoleCloseReason> {
    const { session, controller } = admitted;
    const { signal } = controller;
    const { onAdmission, closeSocket } = this.options;
    // An error after the close frame must not end the process.
    socket.on('error', () => undefined);
    let opened: OpenedConsole | null = null;
    let reason: ConsoleCloseReason;
    try {
      signal.throwIfAborted();
      const run = await prepare(signal);
      signal.throwIfAborted();
      if (typeof run === 'string') reason = run;
      else {
        opened = this.open(admitted, socket);
        if (opened) {
          onAdmission?.(session, 'admitted');
          if (exchange) opened.monitor.startStreaming();
          reason = await run(opened.console);
        } else reason = 'limit';
      }
    } catch (error) {
      reason = signal.aborted ? reasonOfSignal(signal) : failureOf(error);
    }
    if (!opened)
      onAdmission?.(session, reason === 'limit' ? 'limit' : 'refused');
    opened?.monitor.dispose();
    exchange?.end(reason);
    this.release(session);
    closeSocket(socket, reason);
    onEnd(reason, opened?.served() ?? null);
    return reason;
  }

  /** Opens an admitted session on its socket and watches it. Null when a limit is reached by now. */
  private open(
    { session, controller, account, reauthorize }: AdmittedConsole<S>,
    socket: WebSocket,
  ): OpenedConsole | null {
    const limits = this.options.limits();
    const open = this.store.openCounts(session);
    if (
      open.target >= limits.maxPerTarget ||
      open.user >= limits.maxPerUser ||
      open.total >= limits.maxSessions
    ) {
      return null;
    }
    session.open = true;
    const monitor = monitorConsoleSession(
      socket,
      controller,
      account,
      reauthorize,
      {
        setupMs: consoleSetupMs,
        recheckMs: consoleRecheckMs,
        unverifiedMs: consoleUnverifiedMs,
        idleMs: limits.idleMs,
        lifetimeMs: limits.lifetimeMs,
      },
      this.options.closeSocket,
    );
    const startedAt = Date.now();
    const bytes = { to_browser: 0, to_guest: 0 };
    let established = false;
    return {
      monitor,
      console: {
        signal: controller.signal,
        onInput: monitor.onInput,
        onDrained: monitor.onDrained,
        onEstablished: () => {
          established = true;
          monitor.startStreaming();
        },
        onBytes: (direction, count) => {
          bytes[direction] += count;
        },
      },
      served: () => ({
        established,
        durationMs: Date.now() - startedAt,
        bytesToBrowser: bytes.to_browser,
        bytesToGuest: bytes.to_guest,
      }),
    };
  }

  /** Forgets a session: one that ended, or was claimed and will not be opened. */
  release(session: ConsoleSession<S>) {
    this.options.onRelease?.(session);
    this.active.delete(session);
    this.store.remove(session);
  }

  // ---- what there is ----

  /** Every session that a browser took or may still take. */
  list(): ConsoleSession<S>[] {
    return [...this.active.keys(), ...this.store.pending(() => true)];
  }

  /** The targets with a console open or opening now, each as one of its sessions. */
  openTargets(): ConsoleSession<S>[] {
    const targets = new Map<string, ConsoleSession<S>>();
    for (const session of this.active.keys()) {
      targets.set(session.targetKey, session);
    }
    return [...targets.values()];
  }

  // ---- ending consoles ----

  /** Closes the consoles that match and forgets the unopened sessions that do. Returns how many. */
  closeWhere(
    match: (session: ConsoleSession<S>) => boolean,
    reason: ConsoleCloseReason,
  ): number {
    let closed = 0;
    for (const [session, controller] of this.active) {
      if (!match(session)) continue;
      controller.abort(reason);
      closed += 1;
    }
    return closed + this.forgetPending(match);
  }

  /** Forgets the unopened sessions that match, and leaves open consoles alone. Returns how many. */
  forgetPending(match: (session: ConsoleSession<S>) => boolean): number {
    const pending = this.store.pending(match);
    for (const session of pending) this.store.remove(session);
    return pending.length;
  }

  /**
   * Closes the consoles of these users, or of everyone for null, forgets their
   * unopened sessions and refuses their mints in flight. Returns how many
   * sessions were closed or forgotten.
   */
  revokeForUsers(userIds: readonly string[] | null): number {
    if (userIds === null) return this.closeAll('revoked');
    const users = new Set(userIds);
    for (const attempt of this.minting) {
      if (users.has(attempt.userId)) attempt.revoked = true;
    }
    return this.closeWhere((session) => users.has(session.userId), 'revoked');
  }

  /** Closes every console, forgets every unopened session and refuses every mint in flight. */
  closeAll(reason: ConsoleCloseReason): number {
    for (const attempt of this.minting) attempt.revoked = true;
    return this.closeWhere(() => true, reason);
  }

  /** Closes everything, and waits for the consoles to be gone. */
  async shutdown() {
    this.closeAll('closed');
    await waitForConsolesToEnd(() => this.active.size === 0);
  }
}
