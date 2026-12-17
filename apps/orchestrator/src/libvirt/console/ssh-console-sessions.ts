import {
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  ConnectionClosedError,
  SshChannelRefusedError,
} from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import type { Duplex } from 'node:stream';
import { abortable } from '../connection/abortable';
import { rawErrorDetail } from '../connection/error-mapping';
import type { HostConsoleStatus } from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';

/** A console SSH session closes this long after its last channel closed. */
export const CONSOLE_SSH_IDLE_MS = 60_000;

/** What the sessions report to metrics. `LibvirtMetrics` implements it. */
export interface ConsoleSshMetricsSink {
  /** The host has (or no longer has) a console SSH session. */
  consoleSshSession(hostId: HostId, open: boolean): void;
  /** One channel open: `opened`, `refused` (forwarding not allowed) or `failed`. */
  consoleSshChannel(
    hostId: HostId,
    outcome: 'opened' | 'refused' | 'failed',
  ): void;
}

/** How a host's console SSH session is opened: the host connection's transport. */
export type ConsoleSessionOpener = Pick<
  LibvirtHostRegistry,
  'connection' | 'subscribe'
>;

interface HostEntry {
  session: SshSession | null;
  /** The session being opened, shared by every caller that arrives meanwhile. */
  opening: Promise<SshSession> | null;
  channels: Set<Duplex>;
  /** Channel opens in progress; they keep the session from idling out. */
  reserved: number;
  idle: NodeJS.Timeout | null;
  lastFailure: HostConsoleStatus['lastFailure'];
}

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
 * One console SSH session per remote host, separate from the libvirt
 * connections and shared by every console and automation channel on the
 * host. Opened on the first channel, closed `CONSOLE_SSH_IDLE_MS` after the
 * last one closed. A host that refuses the channel is recorded with its time
 * for health and for the mint. Built by a factory in `LibvirtModule`.
 */
export class SshConsoleSessions implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SshConsoleSessions.name);
  private readonly hosts = new Map<HostId, HostEntry>();
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly registry: ConsoleSessionOpener,
    private readonly metrics: ConsoleSshMetricsSink,
    private readonly now: () => Date = () => new Date(),
    private readonly idleMs: number = CONSOLE_SSH_IDLE_MS,
  ) {}

  onModuleInit() {
    // A disabled or removed host takes its console session down with it.
    this.unsubscribe = this.registry.subscribe((hostId, state) => {
      if (state.state === 'disabled') this.forget(hostId);
    });
  }

  async onModuleDestroy() {
    this.unsubscribe?.();
    await Promise.all([...this.hosts.keys()].map((id) => this.forget(id)));
  }

  /** Health's view of the host. */
  status(hostId: HostId): HostConsoleStatus {
    const entry = this.hosts.get(hostId);
    return {
      lastFailure: entry?.lastFailure ?? null,
      sshSession: entry && entry.channels.size > 0 ? 'open' : 'idle',
    };
  }

  /**
   * Opens a Unix-socket channel on the host's session, opening the session
   * first when there is none. `Denied` with `reason: 'console_forwarding_refused'`
   * when the host's sshd refuses it; `ConnectionLost` when the socket or the
   * session fails; the host connection's errors (`HostUnavailable`,
   * `Timeout`, `Denied`) when the session cannot be opened; the signal's
   * reason on abort.
   */
  async openChannel(
    hostId: HostId,
    socketPath: string,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    const entry = this.entryOf(hostId);
    this.cancelIdle(entry);
    entry.reserved += 1;
    try {
      // A shared session that died since it was last used is replaced once.
      for (let attempt = 0; ; attempt += 1) {
        const session = await this.sessionOf(hostId, entry, signal).catch(
          (error: unknown) => {
            if (!signal?.aborted) {
              this.metrics.consoleSshChannel(hostId, 'failed');
            }
            throw error;
          },
        );
        try {
          const stream = await session.openStreamLocal(socketPath, signal);
          entry.lastFailure = null;
          this.metrics.consoleSshChannel(hostId, 'opened');
          return this.track(hostId, entry, stream);
        } catch (error) {
          if (signal?.aborted) throw signal.reason;
          if (
            attempt === 0 &&
            error instanceof ConnectionClosedError &&
            entry.session === session
          ) {
            this.dropSession(hostId, entry, session);
            continue;
          }
          throw await this.mapped(hostId, entry, session, error);
        }
      }
    } finally {
      entry.reserved -= 1;
      this.idleIfUnused(hostId, entry);
    }
  }

  /**
   * Whether the host lets this session open channels to Unix sockets at all:
   * true as soon as one libvirt socket opens (the channel is closed at once).
   * Anything but a refusal ends the probe with `false`.
   */
  private async forwardingWorks(session: SshSession): Promise<boolean> {
    for (const path of PROBE_SOCKETS) {
      try {
        (await session.openStreamLocal(path)).destroy();
        return true;
      } catch (error) {
        if (!(error instanceof SshChannelRefusedError)) return false;
      }
    }
    return false;
  }

  private async isRefusal(
    session: SshSession,
    error: SshChannelRefusedError,
  ): Promise<boolean> {
    if (isDefiniteRefusal(error)) return true;
    return error.reason === 2 && !(await this.forwardingWorks(session));
  }

  private async mapped(
    hostId: HostId,
    entry: HostEntry,
    session: SshSession,
    error: unknown,
  ) {
    if (
      error instanceof SshChannelRefusedError &&
      (await this.isRefusal(session, error))
    ) {
      entry.lastFailure = {
        reason: 'console_forwarding_refused',
        at: this.now(),
      };
      this.metrics.consoleSshChannel(hostId, 'refused');
      this.logger.warn(
        `Host ${hostId} refused the console channel (SSH reason ${error.reason}).`,
      );
      return new LibvirtAdapterError(
        'Denied',
        'The host does not allow console forwarding.',
        'console_forwarding_refused',
      );
    }
    this.metrics.consoleSshChannel(hostId, 'failed');
    this.logger.warn(
      `A console channel on host ${hostId} failed: ${rawErrorDetail(error)}`,
    );
    return new LibvirtAdapterError('ConnectionLost');
  }

  private entryOf(hostId: HostId): HostEntry {
    let entry = this.hosts.get(hostId);
    if (!entry) {
      entry = {
        session: null,
        opening: null,
        channels: new Set(),
        reserved: 0,
        idle: null,
        lastFailure: null,
      };
      this.hosts.set(hostId, entry);
    }
    return entry;
  }

  private async sessionOf(
    hostId: HostId,
    entry: HostEntry,
    signal?: AbortSignal,
  ): Promise<SshSession> {
    if (entry.session) return entry.session;
    entry.opening ??= this.start(hostId, entry);
    return signal ? abortable(entry.opening, signal) : entry.opening;
  }

  private async start(hostId: HostId, entry: HostEntry): Promise<SshSession> {
    try {
      const session = await this.registry
        .connection(hostId)
        .openConsoleSession();
      if (this.hosts.get(hostId) !== entry) {
        // The host was disabled or removed while the session opened: nobody tracks this entry any more.
        await session.close().catch(() => undefined);
        throw new LibvirtAdapterError('HostUnavailable');
      }
      entry.session = session;
      this.metrics.consoleSshSession(hostId, true);
      void session.closed.then(() => this.dropSession(hostId, entry, session));
      // Every opener may have given up while this ran: nobody else would arm the idle close.
      this.idleIfUnused(hostId, entry);
      return session;
    } finally {
      entry.opening = null;
    }
  }

  /** Forgets a session that ended, or that a caller found dead. */
  private dropSession(hostId: HostId, entry: HostEntry, session: SshSession) {
    if (entry.session !== session) return;
    entry.session = null;
    this.cancelIdle(entry);
    this.metrics.consoleSshSession(hostId, false);
    void session.close().catch(() => undefined);
  }

  private track(hostId: HostId, entry: HostEntry, stream: Duplex): Duplex {
    entry.channels.add(stream);
    stream.once('close', () => {
      entry.channels.delete(stream);
      this.idleIfUnused(hostId, entry);
    });
    return stream;
  }

  private idleIfUnused(hostId: HostId, entry: HostEntry) {
    if (
      !entry.session ||
      entry.channels.size > 0 ||
      entry.reserved > 0 ||
      entry.idle
    ) {
      return;
    }
    const session = entry.session;
    entry.idle = setTimeout(() => {
      entry.idle = null;
      if (entry.channels.size > 0 || entry.reserved > 0) return;
      this.logger.debug(`Closing the idle console SSH session of ${hostId}.`);
      this.dropSession(hostId, entry, session);
    }, this.idleMs);
    entry.idle.unref();
  }

  private cancelIdle(entry: HostEntry) {
    if (entry.idle) clearTimeout(entry.idle);
    entry.idle = null;
  }

  /** Closes the host's session and every channel on it, and forgets the host. */
  private async forget(hostId: HostId): Promise<void> {
    const entry = this.hosts.get(hostId);
    if (!entry) return;
    this.hosts.delete(hostId);
    this.cancelIdle(entry);
    const session = entry.session;
    entry.session = null;
    if (!session) return;
    this.metrics.consoleSshSession(hostId, false);
    await session.close().catch(() => undefined);
  }
}
