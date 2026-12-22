import type { LibvirtClient, LogEntry } from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import { adapterLogger, type AdapterLogger } from '../log';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type {
  HostId,
  HostInfo,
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
  type HostCalls,
  type HostCallFunction,
  type HostCallOptions,
} from './host-call';
import type { HostConnectionHooks } from './host-connection-hooks';
import { HOST_LANES, MAX_DEDICATED_CLIENTS, type HostLane } from './host-lanes';
import {
  ConnectDeadlineError,
  classifyConnectFailure,
  HostConnectError,
  safeReason,
} from './host-reasons';
import { sameState } from './host-state';
import { openClient, type HostTransport } from './host-transport';
import type { HostMetricsSink } from './host-metrics';

const CONNECT_DEADLINE_MS = 10_000;
/** How long calls already running on the other lanes may finish after the event connection was lost. */
const LANE_DRAIN_MS = 30_000;
/** Keepalive for the connections of the lanes: a dead peer is noticed within about 25 s. */
const KEEPALIVE = { interval: 5_000, count: 5 } as const;

export interface HostConnectionDependencies {
  transport: HostTransport;
  hooks: HostConnectionHooks;
  metrics: HostMetricsSink;
  random?: () => number;
  now?: () => Date;
}

/** Why the wait between attempts ended early. */
class ReconnectRequested extends Error {
  override name = 'ReconnectRequested';

  constructor() {
    super('An attempt was requested.');
  }
}

interface Session {
  client: LibvirtClient;
  info: HostInfo;
  /** The event connection carries the `events` lane. */
  lanes: Readonly<Record<HostLane, CallPool>>;
  /** Aborts when the session ends. Hooks use it as their subscriptions' lifetime. */
  lifetime: AbortController;
  announced: boolean;
}

/**
 * One host's connections and state: an event connection, the call lanes and a
 * reconnect loop. `start` begins connecting and keeps the host connected with
 * exponential backoff; `stop` closes everything and the host is `disabled`.
 *
 * States: `connecting` only for the first attempt after `start`. A failed or
 * dropped connection is `unreachable` (or `unsupported`, `host-key-changed`)
 * while the next attempts run, so the state does not flap on every retry and `since` keeps the time the
 * problem began.
 */
export class LibvirtHostConnection implements HostCalls {
  readonly #logger: AdapterLogger;
  readonly #listeners = new Set<(state: HostState) => void>();
  readonly #random: () => number;
  readonly #now: () => Date;
  readonly #dedicated = pLimit(MAX_DEDICATED_CLIENTS);
  #state: HostState = { state: 'disabled' };
  #session: Session | null = null;
  #run: AbortController | null = null;
  #loop: Promise<void> = Promise.resolve();
  /** Wakes the wait between attempts. */
  #wake: AbortController | null = null;
  /** An attempt was asked for while one was running: the wait after it is skipped. */
  #retryRequested = false;
  readonly #attemptWaiters = new Set<() => void>();

  constructor(
    readonly hostId: HostId,
    private readonly deps: HostConnectionDependencies,
  ) {
    this.#logger = adapterLogger(`LibvirtHost[${hostId}]`);
    this.#random = deps.random ?? Math.random;
    this.#now = deps.now ?? (() => new Date());
    deps.metrics.hostState(hostId, 'disabled');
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
    this.#retryRequested = false;
    this.#setState({ state: 'connecting', since: this.#now() });
    this.#loop = this.#connectLoop(run.signal);
  }

  /** Refuses calls, closes every connection and settles in `disabled`. */
  async stop(): Promise<void> {
    const run = this.#run;
    if (!run) return;
    this.#run = null;
    run.abort(new HostStoppedError());
    if (this.#session) this.#detach(this.#session, 'closed');
    this.#setState({ state: 'disabled' });
    this.#attemptEnded();
    await this.#loop;
  }

  /**
   * Makes the next connect attempt now instead of after the backoff wait, and
   * waits for that attempt to end (at most a little over the connect
   * deadline). Does nothing for a host that is stopped or already connected.
   */
  async reconnectNow(): Promise<void> {
    if (!this.#run || this.#state.state === 'connected') return;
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
  }

  /** Ends the live connection as if it was lost: the reconnect finds out what the host is now. */
  drop(): void {
    void this.#session?.client.close().catch(() => undefined);
  }

  #attemptEnded() {
    for (const done of [...this.#attemptWaiters]) done();
  }

  /**
   * Runs `fn` on its lane with the deadline, abort and error mapping of
   * `runHostCall`. Throws `HostUnavailable` unless the host is connected.
   */
  call<T>(options: HostCallOptions, fn: HostCallFunction<T>): Promise<T> {
    const session = this.#session;
    if (!session || this.#state.state !== 'connected') {
      return Promise.reject(new LibvirtAdapterError('HostUnavailable'));
    }
    return runHostCall(
      session.lanes,
      this.hostId,
      options,
      fn,
      this.deps.metrics,
    );
  }

  /**
   * Opens a libvirt connection of its own, outside the lanes, for a long data
   * stream (a volume upload). The caller closes it; a caller past
   * `MAX_DEDICATED_CLIENTS` waits until one is closed. Without keepalive, so
   * the daemon never drops a transfer that waits on a slow sender; a vanished
   * host still ends it through the transport. `HostUnavailable` unless the
   * host is connected.
   */
  openDedicatedClient(signal?: AbortSignal): Promise<LibvirtClient> {
    const opened = new Promise<LibvirtClient>((resolve, reject) => {
      void this.#dedicated(async () => {
        try {
          const client = await this.#openDedicated(signal);
          resolve(client);
          await client.closed;
        } catch (error) {
          reject(error);
        }
      });
    });
    if (!signal) return opened;
    return abortable(opened, signal, (client) => {
      void client.close().catch(() => undefined);
    });
  }

  async #openDedicated(signal?: AbortSignal): Promise<LibvirtClient> {
    signal?.throwIfAborted();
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
    this.deps.metrics.hostState(this.hostId, next.state);
    for (const listener of this.#listeners) {
      try {
        listener(next);
      } catch (error) {
        this.#logger.error(`State listener failed: ${rawErrorDetail(error)}`);
      }
    }
  }

  #fail(state: HostConnectError['state'], reason: SafeReason) {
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
        session.announced = true;
        this.#setState({
          state: 'connected',
          since: this.#now(),
          info: session.info,
        });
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
            hostId: this.hostId,
            client,
            signal: lifetime.signal,
          }),
          signal,
        );
      }
      const lanes = this.#openLanes(client);
      lanes.read.warm();
      return {
        client,
        info: reading.info,
        lanes,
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

  #openLanes(eventClient: LibvirtClient): Session['lanes'] {
    const lane = (name: HostLane) =>
      new CallPool({
        ...HOST_LANES[name],
        ...(name === 'events'
          ? {
              initial: [eventClient],
              open: () =>
                Promise.reject(new LibvirtAdapterError('ConnectionLost')),
            }
          : { open: () => this.#openLaneClient() }),
        onChange: (stats) => this.deps.metrics.pool(this.hostId, stats, name),
        onFull: (subjects) =>
          this.#logger.warn(
            `The ${name} lane has been full for a minute, held by ${subjects.join(', ') || 'reads'}.`,
          ),
      });
    return {
      events: lane('events'),
      read: lane('read'),
      slow: lane('slow'),
      pools: lane('pools'),
      change: lane('change'),
      long: lane('long'),
      power: lane('power'),
    };
  }

  async #openLaneClient(): Promise<LibvirtClient> {
    try {
      return await openClient(
        this.deps.transport,
        { keepalive: KEEPALIVE, logger: this.#clientLogger },
        CONNECT_DEADLINE_MS,
      );
    } catch (error) {
      this.#logger.warn(`Lane connection failed: ${rawErrorDetail(error)}`);
      throw new LibvirtAdapterError(
        libvirtErrorKind(error) === 'Denied' ? 'Denied' : 'ConnectionLost',
      );
    }
  }

  #runConnectedHooks() {
    for (const hook of this.deps.hooks.list()) {
      if (!hook.connected) continue;
      void (async () => hook.connected?.(this.hostId))().catch(
        (error: unknown) =>
          this.#logger.error(`Connected hook failed: ${rawErrorDetail(error)}`),
      );
    }
  }

  /** Ends what the session told others: no event or call uses it from here on. */
  #detach(session: Session, cause: 'lost' | 'closed') {
    if (this.#session === session) this.#session = null;
    session.lifetime.abort(new HostStoppedError());
    if (!session.announced) return;
    session.announced = false;
    for (const hook of this.deps.hooks.list()) {
      try {
        hook.disconnected?.(this.hostId, cause);
      } catch (error) {
        this.#logger.error(
          `Disconnected hook failed: ${rawErrorDetail(error)}`,
        );
      }
    }
  }

  async #endSession(session: Session, cause: 'lost' | 'closed') {
    this.#detach(session, cause);
    const { events, ...others } = session.lanes;
    // The event connection ended, not necessarily the others: calls already running (a start, say) may finish.
    const graceMs = cause === 'lost' ? LANE_DRAIN_MS : 0;
    const closing = Promise.all(
      Object.values(others).map((lane) => lane.close({ graceMs })),
    );
    await events.close();
    if (cause === 'closed') await closing;
    await session.client.close().catch(() => undefined);
  }
}
