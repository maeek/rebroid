import type { Duplex } from 'node:stream';
import type { MachineRef } from './libvirt-host';

/** Injection token for the console port. The adapter binds it with `useExisting`. */
export const LIBVIRT_CONSOLE = Symbol('LIBVIRT_CONSOLE');

/**
 * Where a machine's VNC server listens. `path` is null while the machine is
 * shut off: libvirt generates the path when the machine starts.
 * @public
 */
export interface ConsoleSocket {
  path: string | null;
}

/**
 * Why the VNC console needs a change to the machine's definition:
 * `no-vnc` (no VNC graphics), `tcp-listen` (VNC listens on an address or
 * network, not on a Unix socket) or `not-shared` (the share policy is not
 * `force-shared`, so a viewer could disconnect the others).
 * @public
 */
export type ConsoleSetupReason = 'no-vnc' | 'tcp-listen' | 'not-shared';

/**
 * What a machine's console can do right now and after its next start.
 * @public
 */
export interface MachineConsoleInfo {
  ref: MachineRef;
  /**
   * libvirt's domain id while the machine runs or is paused; null when it is
   * shut off. Part of the run's identity: a new run has a new id.
   */
  domainId: number | null;
  vnc:
    | { state: 'ready'; socket: ConsoleSocket; passwordSet: boolean }
    /** The inactive definition is set up for the console, the running machine is not. */
    | { state: 'restart-required' }
    | { state: 'setup-required'; reason: ConsoleSetupReason }
    /** The socket's path is not under a directory the orchestrator can reach (local host only). */
    | { state: 'unreachable'; reason: 'outside-mounts' };
  pointer: 'tablet' | 'relative-only';
  clipboard:
    | { state: 'agent-connected' }
    | { state: 'agent-disconnected' }
    | {
        state: 'unavailable';
        reason: 'no-channel' | 'spice-agent-channel' | 'host-too-old';
      };
}

/**
 * When a console setup takes effect: `next-start` when the machine's
 * definition changed or a running machine still has to restart to get the
 * definition it has, `already` when the machine is set up. libvirt cannot
 * change the graphics of a running machine, so it is never `now`.
 * @public
 */
export type ConsoleSetupAppliesAt = 'next-start' | 'already';

/** What `setUpConsole` did. */
export interface ConsoleSetupResult {
  appliesAt: ConsoleSetupAppliesAt;
}

/**
 * What the console transport knows about a host, for health. `sshSession` is
 * `open` while a console SSH session carries at least one channel, `idle`
 * for an SSH host with none (the session may linger up to 60 s), `n/a` for
 * the local host. `lastFailure` is the last refused console channel and stays
 * until a channel opens again.
 * @public
 */
export interface HostConsoleStatus {
  lastFailure: { reason: 'console_forwarding_refused'; at: Date } | null;
  sshSession: 'open' | 'idle' | 'n/a';
}

/** An open byte stream to a machine's VNC server. */
export interface OpenedVnc {
  stream: Duplex;
  /** The VNC password set on the machine, or null. Never log or return it past the pipe. */
  password: string | null;
  /** How the stream reaches the machine: a local socket, or a channel over an SSH host. No host details. */
  transport: 'local' | 'ssh';
}

/**
 * The console transport of a machine. Every method fails with a
 * `LibvirtAdapterError`: `NotFound` for an unknown host or machine,
 * `HostUnavailable`, `ConnectionLost` or `Timeout` when the host or the
 * socket cannot be reached.
 * @public
 */
export interface LibvirtConsolePort {
  /** Reads the machine's definition, live and inactive. */
  getConsoleInfo(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineConsoleInfo>;
  /**
   * Edits the machine's stored definition so the console works: the VNC
   * graphics listens on a Unix socket libvirt names and is shared, a USB
   * tablet exists and, where the host supports it, a clipboard channel.
   * Nothing else changes and nothing is defined when nothing needs to change.
   * It never restarts the machine: a running one gets the definition at its
   * next start. `Unsupported` for a transient machine, which has no stored
   * definition; `NotFound`, `HostUnavailable`, `ConnectionLost` and `Timeout`
   * as the other methods.
   */
  setUpConsole(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<ConsoleSetupResult>;
  /**
   * A byte stream to the VNC server of the run named by `domainId`.
   * `InvalidState` when the run changed or the VNC console is not ready;
   * `Unsupported` when the socket is outside the reachable directories or the
   * host's kind is not served yet; `ConnectionLost` when the socket refuses
   * or is missing; `Timeout` after the 5 s connect deadline. On an SSH host
   * the stream is a Unix-socket channel on the host's console SSH session; a
   * refusal is `Denied` with `reason: 'console_forwarding_refused'`.
   */
  openVnc(
    ref: MachineRef,
    domainId: number,
    signal?: AbortSignal,
  ): Promise<OpenedVnc>;
  /** The host's console transport status for health. Never throws; an unknown host reads as `n/a`. */
  hostConsoleStatus(hostId: string): HostConsoleStatus;
}
