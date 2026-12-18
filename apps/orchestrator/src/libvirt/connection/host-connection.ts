import { Logger } from '@nestjs/common';
import type { LibvirtClient, LogEntry } from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type {
  HostId,
  HostInfo,
  HostKind,
  HostState,
  SafeReason,
} from '../contracts/libvirt-host';
import {
  abortable,
  abortableSleep,
  HostStoppedError,
  whenAborted,
} from './abortable';
import { reconnectDelayMs, STABLE_CONNECTION_MS } from './backoff';
import { CallPool } from './call-pool';
import { libvirtErrorKind, rawErrorDetail } from './error-mapping';
import { readHostInfo, versionGate } from './host-info';
import {
  runHostCall,
  type HostCallFunction,
  type HostCallOptions,
} from './host-call';
import type { HostConnectionHooks } from './host-connection-hooks';
import {
  ConnectDeadlineError,
  classifyConnectFailure,
  HostConnectError,
  safeReason,
} from './host-reasons';
import { openClient, type HostTransport } from './host-transport';
import type { HostMetricsSink } from './libvirt-metrics';

const CONNECT_DEADLINE_MS = 10_000;
/** How long calls already running on the pool may finish after the event connection was lost. */
const POOL_DRAIN_MS = 30_000;
/** Keepalive for the event and pool connections: a dead peer is noticed within about 25 s. */
const KEEPALIVE = { interval: 5_000, count: 5 } as const;

export interface HostConnectionConfig {
  id: HostId;
  name: string;
  kind: HostKind;
  /** Call connections, 1 to 4. */
  poolSize: number;
}

export interface HostConnectionDependencies {
  transport: HostTransport;
  hooks: HostConnectionHooks;
  metrics: HostMetricsSink;
  random?: () => number;
  now?: () => Date;
}

interface Session {
  client: LibvirtClient;
  info: HostInfo;
  event: CallPool;
  pool: CallPool;
  /** Aborts when the session ends. Hooks use it as their subscriptions' lifetime. */
  lifetime: AbortController;
  announced: boolean;
}

/** Why the wait between attempts ended early. */
class ReconnectRequested extends Error {
  override name = 'ReconnectRequested';

  constructor() {
    super('An attempt was requested.');
  }
}

const sameState = (left: HostState, right: HostState) =>
  left.state === right.state &&
  (left.state === 'disabled' ||
    (right.state !== 'disabled' &&
      left.state !== 'connected' &&
      right.state !== 'connected' &&
      left.reason?.code === right.reason?.code));

/**
 * One host's connections and state: an event connection, a call pool and a
 * reconnect loop. `start` begins connecting and keeps the host connected with
 * exponential backoff; `stop` closes everything and the host is `disabled`.
 *
 * States: `connecting` only for the first attempt after `start`. A failed or
 * dropped connection is `unreachable` (or `unsupported`, `host-key-changed`)
 * while the next attempts run, so the state does not flap on every retry and
 * `since` keeps the time the problem began.
 */
export class LibvirtHostConnection {
  readonly #logger: Logger;
  readonly #listeners = new Set<(state: HostState) => void>();
  readonly #random: () => number;
  readonly #now: () => Date;
  #state: HostState = { state: 'disabled' };
  #session: Session | null = null;
  #run: AbortController | null = null;
  #loop: Promise<void> = Promise.resolve();
  /** Wakes the wait between attempts. */
  #wake: AbortController | null = null;
  /** An admin asked for an attempt now while one was running: the wait after it is skipped. */
  #retryRequested = false;
  readonly #attemptWaiters = new Set<() => void>();

  constructor(
    readonly host: HostConnectionConfig,
    private readonly deps: HostConnectionDependencies,
  ) {
    this.#logger = new Logger(`LibvirtHost[${host.id}]`);
    this.#random = deps.random ?? Math.random;
    this.#now = deps.now ?? (() => new Date());
    deps.metrics.hostState(host.id, 'disabled');
  }

  get state(): HostState {
    return this.#state;
  }

  /** Notifies on every state change. Returns a function that stops it. */
  subscribe(listener: (state: HostState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Starts connecting and reconnecting. Does nothing while already started. */
  start(): void {
    if (this.#run) return;
    const run = new AbortController();
    this.#run = run;
    this.#setState({ state: 'connecting', since: this.#now() });
    this.#loop = this.#connectLoop(run.signal);
  }

  /** Closes every connection, refuses calls and settles in `disabled`. */
  async stop(): Promise<void> {
    const run = this.#run;
    if (!run) return;
    this.#run = null;
    run.abort(new HostStoppedError());
    this.#setState({ state: 'disabled' });
    this.#attemptEnded();
    await this.#loop;
  }

  /**
   * Makes the next connect attempt now instead of after the backoff wait, and
   * waits for that attempt to end (at most a little over the connect
   * deadline). Does nothing for a host that is stopped or already connected.
   * Returns the state afterwards.
   */
  async reconnectNow(): Promise<HostState> {
    if (!this.#run || this.#state.state === 'connected') return this.#state;
    this.deps.transport.retryNow?.();
    this.#retryRequested = true;
    this.#wake?.abort(new ReconnectRequested());
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#attemptWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, CONNECT_DEADLINE_MS + 2_000);
      this.#attemptWaiters.add(done);
    });
    return this.#state;
  }

  #attemptEnded() {
    for (const done of [...this.#attemptWaiters]) done();
  }

  /**
   * Runs `fn` on a call-pool connection (or the event connection with
   * `lane: 'event'`) with the deadline, abort and error mapping of
   * `runHostCall`. Throws `HostUnavailable` unless the host is connected.
   */
  call<T>(options: HostCallOptions, fn: HostCallFunction<T>): Promise<T> {
    const session = this.#session;
    if (!session || this.#state.state !== 'connected') {
      return Promise.reject(new LibvirtAdapterError('HostUnavailable'));
    }
    const pool = options.lane === 'event' ? session.event : session.pool;
    return runHostCall(pool, this.host.id, options, fn, this.deps.metrics);
  }

  /**
   * Opens an SSH session of its own through the host's transport, without a
   * command, for console channels. The caller owns and closes it. A changed
   * host key drops the live connection so the reconnect loop applies the
   * host's `host-key-changed` handling. `Unsupported` for a host that is not
   * reached over SSH, `HostUnavailable` unless the host is connected.
   */
  async openConsoleSession(signal?: AbortSignal): Promise<SshSession> {
    const { transport } = this.deps;
    if (!transport.openSession) throw new LibvirtAdapterError('Unsupported');
    const live = this.#session;
    if (!live || this.#state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    const attempt = new AbortController();
    const timer = setTimeout(
      () => attempt.abort(new ConnectDeadlineError()),
      CONNECT_DEADLINE_MS,
    );
    const onOuterAbort = () => attempt.abort(signal?.reason);
    if (signal?.aborted) onOuterAbort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });
    try {
      return await abortable(
        transport.openSession(attempt.signal),
        attempt.signal,
        (late) => void late.close().catch(() => undefined),
      );
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof ConnectDeadlineError) {
        throw new LibvirtAdapterError('Timeout');
      }
      if (
        error instanceof HostConnectError &&
        error.state === 'host-key-changed'
      ) {
        // The key the host presents is not the pinned one: end the live connection, whose reconnect reports it.
        void live.client.close().catch(() => undefined);
        throw new LibvirtAdapterError('HostUnavailable');
      }
      this.#logger.warn(`Console SSH session failed: ${rawErrorDetail(error)}`);
      const kind = libvirtErrorKind(error);
      throw new LibvirtAdapterError(
        kind === 'Denied' || kind === 'Timeout' ? kind : 'ConnectionLost',
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  /**
   * Opens a libvirt connection of its own, outside the call pool, for a
   * long data stream (a volume upload). The caller closes it. Without
   * keepalive, so the daemon never drops a transfer that waits on a slow
   * sender; a vanished host still ends it through the transport.
   * `HostUnavailable` unless the host is connected.
   */
  async openDedicatedClient(signal?: AbortSignal): Promise<LibvirtClient> {
    if (!this.#session || this.#state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    try {
      return await openClient(
        this.deps.transport,
        { keepalive: false, logger: this.#clientLogger },
        CONNECT_DEADLINE_MS,
        signal,
      );
    } catch (error) {
      if (signal?.aborted) throw error;
      this.#logger.warn(
        `Dedicated connection failed: ${rawErrorDetail(error)}`,
      );
      const kind = libvirtErrorKind(error);
      throw new LibvirtAdapterError(
        kind === 'Denied' || kind === 'Timeout' ? kind : 'ConnectionLost',
      );
    }
  }

  readonly #clientLogger = (entry: LogEntry) => {
    const line = `${entry.message}`;
    if (entry.level === 'warn') {
      this.#logger.warn(line);
    } else {
      this.#logger.debug(line);
    }
  };

  #setState(next: HostState) {
    if (sameState(this.#state, next)) return;
    this.#state = next;
    this.deps.metrics.hostState(this.host.id, next.state);
    for (const listener of this.#listeners) {
      try {
        listener(next);
      } catch (error) {
        this.#logger.error(`State listener failed: ${rawErrorDetail(error)}`);
      }
    }
  }

  #fail(
    state: 'unreachable' | 'unsupported' | 'host-key-changed',
    reason: SafeReason,
  ) {
    const current = this.#state;
    // Keep `since` while the same problem continues.
    const since = current.state === state ? current.since : this.#now();
    this.#setState({ state, since, reason });
  }

  async #connectLoop(runSignal: AbortSignal): Promise<void> {
    let attempt = 0;
    while (!runSignal.aborted) {
      let connectedAt: number | null = null;
      try {
        const session = await this.#connect(runSignal);
        if (runSignal.aborted) {
          await this.#endSession(session, 'closed');
          return;
        }
        connectedAt = performance.now();
        this.#session = session;
        this.#setState({
          state: 'connected',
          since: this.#now(),
          info: session.info,
        });
        session.announced = true;
        this.#runConnectedHooks();
        this.#attemptEnded();
        const lost = await Promise.race([
          session.client.closed.then(() => 'lost' as const),
          whenAborted(runSignal).then(() => 'closed' as const),
        ]);
        await this.#endSession(session, lost);
        if (runSignal.aborted) return;
        this.#logger.warn('The libvirt connection was lost; reconnecting.');
        this.#fail('unreachable', safeReason('connection-lost'));
      } catch (error) {
        if (runSignal.aborted) return;
        const failure = classifyConnectFailure(error);
        this.#logger.warn(
          `Connecting failed (${failure.reason.code}): ${rawErrorDetail(error)}`,
        );
        this.#fail(failure.state, failure.reason);
        this.#attemptEnded();
      }
      if (
        connectedAt !== null &&
        performance.now() - connectedAt >= STABLE_CONNECTION_MS
      ) {
        attempt = 0;
      }
      if (this.#retryRequested) {
        this.#retryRequested = false;
        attempt = 0;
        continue;
      }
      const wake = new AbortController();
      this.#wake = wake;
      try {
        await abortableSleep(
          reconnectDelayMs(attempt, this.#random),
          AbortSignal.any([runSignal, wake.signal]),
        );
      } catch {
        if (runSignal.aborted) return;
        // Woken by `reconnectNow`: attempt again at once, with the backoff started over.
        this.#retryRequested = false;
        attempt = 0;
        continue;
      } finally {
        this.#wake = null;
      }
      attempt += 1;
    }
  }

  async #connect(runSignal: AbortSignal): Promise<Session> {
    const deadline = new AbortController();
    const timer = setTimeout(
      () => deadline.abort(new ConnectDeadlineError()),
      CONNECT_DEADLINE_MS,
    );
    const signal = AbortSignal.any([runSignal, deadline.signal]);
    const lifetime = new AbortController();
    let client: LibvirtClient | undefined;
    try {
      client = await openClient(
        this.deps.transport,
        { keepalive: KEEPALIVE, logger: this.#clientLogger },
        CONNECT_DEADLINE_MS,
        signal,
      );
      const reading = await abortable(readHostInfo(client, signal), signal);
      const unsupported = versionGate(
        reading,
        this.deps.transport.versionPolicy,
      );
      if (unsupported) throw new HostConnectError('unsupported', unsupported);
      for (const hook of this.deps.hooks.list()) {
        if (!hook.subscribe) continue;
        await abortable(
          hook.subscribe({
            hostId: this.host.id,
            client,
            signal: lifetime.signal,
          }),
          signal,
        );
      }
      const eventClient = client;
      const pool = new CallPool({
        size: this.host.poolSize,
        open: () => this.#openPoolClient(),
        onChange: (stats) => this.deps.metrics.pool(this.host.id, stats),
      });
      const event = new CallPool({
        size: 1,
        initial: [eventClient],
        open: () => Promise.reject(new LibvirtAdapterError('ConnectionLost')),
      });
      pool.warm();
      return {
        client: eventClient,
        info: reading.info,
        event,
        pool,
        lifetime,
        announced: false,
      };
    } catch (error) {
      lifetime.abort(error);
      await client?.close().catch(() => undefined);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async #openPoolClient(): Promise<LibvirtClient> {
    try {
      return await openClient(
        this.deps.transport,
        { keepalive: KEEPALIVE, logger: this.#clientLogger },
        CONNECT_DEADLINE_MS,
      );
    } catch (error) {
      this.#logger.warn(`Pool connection failed: ${rawErrorDetail(error)}`);
      throw new LibvirtAdapterError(
        libvirtErrorKind(error) === 'Denied' ? 'Denied' : 'ConnectionLost',
      );
    }
  }

  #runConnectedHooks() {
    for (const hook of this.deps.hooks.list()) {
      if (!hook.connected) continue;
      void (async () => hook.connected?.(this.host.id))().catch(
        (error: unknown) =>
          this.#logger.error(`Connected hook failed: ${rawErrorDetail(error)}`),
      );
    }
  }

  async #endSession(session: Session, cause: 'lost' | 'closed') {
    if (this.#session === session) this.#session = null;
    session.lifetime.abort(new HostStoppedError());
    if (cause === 'lost') {
      // The event connection ended, not necessarily the pool's: calls already running (a start, say) may finish.
      void session.pool
        .close({ graceMs: POOL_DRAIN_MS })
        .catch(() => undefined);
      await session.event.close();
    } else {
      await Promise.all([session.pool.close(), session.event.close()]);
    }
    await session.client.close().catch(() => undefined);
    if (!session.announced) return;
    for (const hook of this.deps.hooks.list()) {
      try {
        hook.disconnected?.(this.host.id, cause);
      } catch (error) {
        this.#logger.error(
          `Disconnected hook failed: ${rawErrorDetail(error)}`,
        );
      }
    }
  }
}
