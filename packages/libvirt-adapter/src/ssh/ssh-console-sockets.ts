import {
  ConnectionClosedError,
  SshChannelRefusedError,
} from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import type { Duplex } from 'node:stream';
import { abortable, withDeadline } from '../connection/abortable';
import { rawErrorDetail } from '../connection/error-mapping';
import type { ConsoleSockets } from '../console/console-sockets';
import type { HostConsoleStatus } from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import {
  GUEST_CONNECT_DEADLINE_MS,
  guestUnreachable,
} from '../guest/guest-sockets';
import { adapterLogger, type AdapterLogger } from '../log';

/** The console SSH session closes this long after its last channel closed. */
export const CONSOLE_SSH_IDLE_MS = 60_000;

/** What the console SSH sessions report. */
export interface SshConsoleMetrics {
  /** The host has (or no longer has) a console SSH session. */
  consoleSshSession(hostId: HostId, open: boolean): void;
  /** One channel open: `opened`, `refused` (forwarding not allowed) or `failed`. */
  consoleSshChannel(
    hostId: HostId,
    outcome: 'opened' | 'refused' | 'failed',
  ): void;
}

/** What lives from one start of the host to its stop. */
interface Run {
  session: SshSession | null;
  /** The session being opened, shared by every caller that arrives meanwhile. */
  opening: Promise<SshSession> | null;
  channels: Set<Duplex>;
  /** Channel opens in progress; they keep the session from idling out. */
  reserved: number;
  idle: NodeJS.Timeout | null;
  lastFailure: HostConsoleStatus['lastFailure'];
}

const newRun = (): Run => ({
  session: null,
  opening: null,
  channels: new Set(),
  reserved: 0,
  idle: null,
  lastFailure: null,
});

/**
 * Sockets every libvirt host has while its daemon runs: the monolithic
 * daemon's, and the modular ones' (`virtqemud`, `virtproxyd`). Opening a
 * channel to one tells a host that forbids forwarding from one whose target
 * socket cannot be connected.
 */
const PROBE_SOCKETS = [
  '/var/run/libvirt/libvirt-sock',
  '/var/run/libvirt/virtproxyd-sock',
  '/var/run/libvirt/virtqemud-sock',
] as const;

/**
 * RFC 4254 channel open failure reasons: 1 administratively prohibited and 3
 * unknown channel type (servers without `direct-streamlocal`) mean the host
 * does not allow the channel. OpenSSH answers a refused `direct-streamlocal`
 * with 2 (connect failed), the same as for a socket it cannot connect to (a
 * missing socket, a permission error), so 2 needs a probe. 4 is a resource
 * shortage.
 */
const isDefiniteRefusal = (error: SshChannelRefusedError) =>
  error.reason === 1 || error.reason === 3;

/**
 * Whether the host lets this session open channels to Unix sockets at all:
 * true as soon as one libvirt socket opens (the channel is closed at once).
 * Anything but a refusal ends the probe with `false`.
 */
const forwardingWorks = async (session: SshSession): Promise<boolean> => {
  for (const path of PROBE_SOCKETS) {
    try {
      (await session.openStreamLocal(path)).destroy();
      return true;
    } catch (error) {
      if (!(error instanceof SshChannelRefusedError)) return false;
    }
  }
  return false;
};

const isRefusal = async (
  session: SshSession,
  error: SshChannelRefusedError,
): Promise<boolean> =>
  isDefiniteRefusal(error) ||
  (error.reason === 2 && !(await forwardingWorks(session)));

/**
 * The VNC sockets of an SSH host and the ports of its guests, each through a
 * channel on one SSH session that every console of the host shares and that is
 * separate from the libvirt connections. It opens with the first channel and
 * closes `CONSOLE_SSH_IDLE_MS` after the last one closed. A refusal of a VNC
 * socket is kept with its time for health and for the mint; what happens to a
 * guest's port says nothing about VNC and is not.
 */
export class SshConsoleSockets implements ConsoleSockets {
  readonly transport = 'ssh';
  readonly #logger: AdapterLogger;
  #run = newRun();

  constructor(
    private readonly hostId: HostId,
    /** Opens the session; fails with a `LibvirtAdapterError`. */
    private readonly openSession: () => Promise<SshSession>,
    private readonly metrics: SshConsoleMetrics,
    private readonly idleMs: number = CONSOLE_SSH_IDLE_MS,
  ) {
    this.#logger = adapterLogger(`LibvirtHost[${hostId}]`);
  }

  /** Any path that can be a socket's: it is the live XML's and is used on the host as it is. */
  reaches(socketPath: string): boolean {
    return socketPath.startsWith('/') && !socketPath.includes('\0');
  }

  status(): HostConsoleStatus {
    const { lastFailure, channels } = this.#run;
    return { lastFailure, sshSession: channels.size > 0 ? 'open' : 'idle' };
  }

  /**
   * `Denied` with `reason: 'console_forwarding_refused'` when the host's sshd
   * refuses the channel; `ConnectionLost` when the socket or the session
   * fails; the errors of `openSession` when there is no session.
   */
  async open(socketPath: string, signal?: AbortSignal): Promise<Duplex> {
    const run = this.#run;
    const stream = await this.#openChannel(
      run,
      (session) => session.openStreamLocal(socketPath, signal),
      (session, error) => this.#mapped(run, session, error),
      signal,
    );
    run.lastFailure = null;
    return stream;
  }

  /**
   * A channel to `port` of `address`, a guest's, as `GuestSockets.open`
   * describes. `Denied` with `reason: 'console_forwarding_refused'` when the
   * host's sshd does not allow it.
   */
  openGuest(
    address: string,
    port: number,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    return this.#openChannel(
      this.#run,
      (session) =>
        withDeadline(
          GUEST_CONNECT_DEADLINE_MS,
          guestUnreachable(),
          signal,
          (within) => session.openTcp(address, port, within),
        ),
      async (_session, error) => this.#guestFailure(error),
      signal,
    );
  }

  async #openChannel(
    run: Run,
    openOn: (session: SshSession) => Promise<Duplex>,
    failureOf: (session: SshSession, error: unknown) => Promise<Error>,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    this.#cancelIdle(run);
    run.reserved += 1;
    try {
      // A shared session that died since it was last used is replaced once.
      for (let attempt = 0; ; attempt += 1) {
        const session = await this.#sessionOf(run, signal).catch(
          (error: unknown) => {
            if (!signal?.aborted) {
              this.metrics.consoleSshChannel(this.hostId, 'failed');
            }
            throw error;
          },
        );
        try {
          const stream = await openOn(session);
          this.metrics.consoleSshChannel(this.hostId, 'opened');
          return this.#track(run, stream);
        } catch (error) {
          if (signal?.aborted) throw signal.reason;
          if (
            attempt === 0 &&
            error instanceof ConnectionClosedError &&
            run.session === session
          ) {
            this.#dropSession(run, session);
            continue;
          }
          throw await failureOf(session, error);
        }
      }
    } finally {
      run.reserved -= 1;
      this.#idleIfUnused(run);
    }
  }

  /** Closes the session and every channel on it, and forgets the last failure. */
  async close(): Promise<void> {
    const run = this.#run;
    this.#run = newRun();
    this.#cancelIdle(run);
    const { session } = run;
    run.session = null;
    if (!session) return;
    this.metrics.consoleSshSession(this.hostId, false);
    await session.close().catch(() => undefined);
  }

  async #mapped(run: Run, session: SshSession, error: unknown) {
    if (
      error instanceof SshChannelRefusedError &&
      (await isRefusal(session, error))
    ) {
      run.lastFailure = {
        reason: 'console_forwarding_refused',
        at: new Date(),
      };
      this.metrics.consoleSshChannel(this.hostId, 'refused');
      this.#logger.warn(
        `The host refused the console channel (SSH reason ${error.reason}).`,
      );
      return new LibvirtAdapterError(
        'Denied',
        undefined,
        'console_forwarding_refused',
      );
    }
    this.metrics.consoleSshChannel(this.hostId, 'failed');
    this.#logger.warn(`A console channel failed: ${rawErrorDetail(error)}`);
    return new LibvirtAdapterError('ConnectionLost');
  }

  /** OpenSSH answers a guest that does not accept the connection with reason 2. */
  #guestFailure(error: unknown): LibvirtAdapterError {
    if (error instanceof SshChannelRefusedError && isDefiniteRefusal(error)) {
      this.metrics.consoleSshChannel(this.hostId, 'refused');
      this.#logger.warn(
        `The host refused the channel to a guest (SSH reason ${error.reason}).`,
      );
      return new LibvirtAdapterError(
        'Denied',
        undefined,
        'console_forwarding_refused',
      );
    }
    this.metrics.consoleSshChannel(this.hostId, 'failed');
    // The deadline's own error.
    if (error instanceof LibvirtAdapterError) return error;
    this.#logger.debug(`A channel to a guest failed: ${rawErrorDetail(error)}`);
    return error instanceof SshChannelRefusedError && error.reason === 2
      ? guestUnreachable()
      : new LibvirtAdapterError('ConnectionLost');
  }

  #sessionOf(run: Run, signal?: AbortSignal): Promise<SshSession> {
    if (run.session) return Promise.resolve(run.session);
    run.opening ??= this.#start(run);
    return signal ? abortable(run.opening, signal) : run.opening;
  }

  async #start(run: Run): Promise<SshSession> {
    try {
      const session = await this.openSession();
      if (this.#run !== run) {
        // The host was stopped while the session opened: nobody tracks this run any more.
        await session.close().catch(() => undefined);
        throw new LibvirtAdapterError('HostUnavailable');
      }
      run.session = session;
      this.metrics.consoleSshSession(this.hostId, true);
      void session.closed.then(() => this.#dropSession(run, session));
      // Every opener may have given up while this ran: nobody else would arm the idle close.
      this.#idleIfUnused(run);
      return session;
    } finally {
      run.opening = null;
    }
  }

  /** Forgets a session that ended, or that a caller found dead. */
  #dropSession(run: Run, session: SshSession) {
    if (run.session !== session) return;
    run.session = null;
    this.#cancelIdle(run);
    this.metrics.consoleSshSession(this.hostId, false);
    void session.close().catch(() => undefined);
  }

  #track(run: Run, stream: Duplex): Duplex {
    run.channels.add(stream);
    stream.once('close', () => {
      run.channels.delete(stream);
      this.#idleIfUnused(run);
    });
    return stream;
  }

  #idleIfUnused(run: Run) {
    const { session } = run;
    if (!session || run.channels.size > 0 || run.reserved > 0 || run.idle) {
      return;
    }
    run.idle = setTimeout(() => {
      run.idle = null;
      this.#logger.debug('Closing the idle SSH session for consoles.');
      this.#dropSession(run, session);
    }, this.idleMs);
    run.idle.unref();
  }

  #cancelIdle(run: Run) {
    if (run.idle) clearTimeout(run.idle);
    run.idle = null;
  }
}
