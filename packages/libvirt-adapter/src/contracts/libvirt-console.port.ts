import type { Duplex } from 'node:stream';
import type { MachineRef } from './libvirt-host';
import type { MachineState } from './libvirt-machine';

/** Injection token for the console port. */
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
   * An opaque identity of the machine's current run while it runs or is
   * paused; null when it is shut off. Compare it for equality only: a new
   * run has a new identity, and the same value never names two runs.
   */
  runId: number | null;
  vnc:
    | { state: 'ready'; socket: ConsoleSocket; passwordSet: boolean }
    /** The inactive definition is set up for the console, the running machine is not. */
    | { state: 'restart-required' }
    | { state: 'setup-required'; reason: ConsoleSetupReason }
    /** The socket's path is not under a directory the process next to the daemon can reach. */
    | { state: 'unreachable'; reason: 'outside-mounts' };
  pointer: 'tablet' | 'relative-only';
  clipboard:
    | { state: 'agent-connected' }
    | { state: 'agent-disconnected' }
    | {
        state: 'unavailable';
        /** `copypaste-off`: a `qemu-vdagent` channel without `<clipboard copypaste='yes'/>`; console setup turns it on. */
        reason:
          | 'no-channel'
          | 'spice-agent-channel'
          | 'host-too-old'
          | 'copypaste-off';
        /** The machine's next start has a clipboard. Agents of v1.0.0 do not say it. */
        afterRestart?: boolean;
      };
}

/**
 * A machine's run and state, with no definition read. Cheap enough for the
 * rechecks that only ask whether a console's run is still the live one.
 * @public
 */
export interface MachineRun {
  /** The run's opaque identity (see `MachineConsoleInfo.runId`); null when it is shut off. */
  runId: number | null;
  state: MachineState;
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
 * `open` while a console SSH session carries at least one channel, `idle` for
 * an SSH host with none, `n/a` for a host of another kind. `lastFailure` is
 * the last refused console channel and stays until a channel opens again.
 * @public
 */
export interface HostConsoleStatus {
  lastFailure: { reason: 'console_forwarding_refused'; at: Date } | null;
  sshSession: 'open' | 'idle' | 'n/a';
}

/** A small picture of a machine's screen, no side longer than 640 pixels. */
export interface MachineScreenshot {
  pngBase64: string;
  width: number;
  height: number;
}

/** An open byte stream to a machine's VNC server. */
export interface OpenedVnc {
  /**
   * Past the RFB version and security handshake, VNC Authentication
   * included: the next bytes are the client's ClientInit. The machine's VNC
   * password stays inside the adapter.
   */
  stream: Duplex;
  /** How the stream reaches the machine: directly, through the host's agent, or a channel over an SSH host. No host details. */
  transport: 'local' | 'agent' | 'ssh';
}

/** The port `openRdp` connects to. */
export const RDP_PORT = 3389;

/** An open byte stream to a port of a machine's guest. */
export interface OpenedGuest {
  /** Raw TCP: encryption and sign-in are the caller's. */
  stream: Duplex;
  /** How the stream reaches the machine (see `OpenedVnc`). */
  transport: OpenedVnc['transport'];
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
   * The machine's run identity and state, without reading its XML. `null`
   * when the host has no such machine; the other failures are as for the
   * other methods. Use it where only the run's identity or state matters.
   */
  getRun(ref: MachineRef, signal?: AbortSignal): Promise<MachineRun | null>;
  /**
   * What the first screen of a running or paused machine shows, taken by the
   * hypervisor: it needs no console setup and the guest does not notice.
   * `InvalidState` when the machine is shut off, `Failed` when it has no screen.
   */
  screenshot(ref: MachineRef, signal?: AbortSignal): Promise<MachineScreenshot>;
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
   * Gives the machine's guest agent channel to the console: a channel that
   * belongs to SPICE becomes a `qemu-vdagent` one in the stored definition.
   * The guest needs no change, because both speak to the same agent. SPICE
   * viewers of the machine lose the clipboard. Nothing else changes. It
   * applies as `setUpConsole` does, with the same failures, and
   * `Unsupported` also on a host that is too old for the channel.
   */
  takeClipboard(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<ConsoleSetupResult>;
  /**
   * A byte stream to the VNC server of the run named by `runId`, with the
   * RFB security handshake done (see `OpenedVnc`). `InvalidState` when the run changed or the VNC console is not ready;
   * `Unsupported` when the socket is outside the reachable directories;
   * `ConnectionLost` when the socket refuses or is missing; `Timeout` after
   * the 5 s connect deadline. An SSH host that refuses the channel is `Denied`
   * with `reason: 'console_forwarding_refused'`. The handshake fails as `Unsupported` with
   * `reason: 'console_auth_unsupported'`
   * for a security type other than None or VNC Authentication, `Denied` for a
   * missing or wrong password, `ConnectionLost` when the server closes or
   * refuses, `Failed` for a malformed answer and `Timeout` past the same 5 s
   * deadline.
   */
  openVnc(
    ref: MachineRef,
    runId: number,
    signal?: AbortSignal,
  ): Promise<OpenedVnc>;
  /**
   * A byte stream to `RDP_PORT` of the guest in the run named by `runId`.
   * `address` is one an administrator stored; with null the host looks the
   * guest up and tries what it finds. `InvalidState` when the run changed or
   * the machine is off; `NotFound` with `reason: 'guest_address_unknown'` when
   * there is no usable address; `ConnectionLost` with
   * `reason: 'guest_rdp_unreachable'` when none answers; `Unsupported` when
   * the host's guests cannot be reached at all. An SSH host that does not
   * allow the channel is `Denied` with `reason: 'console_forwarding_refused'`.
   */
  openRdp(
    ref: MachineRef,
    runId: number,
    address: string | null,
    signal?: AbortSignal,
  ): Promise<OpenedGuest>;
  /**
   * A byte stream to `port` (1 to 65535) of the guest in the run named by
   * `runId`, at an address the machine's host finds. It fails as `openRdp`
   * does, with `reason: 'guest_unreachable'` when no address answers, and is
   * `Unsupported` with `reason: 'agent_outdated'` when the host's agent does
   * not know this operation.
   *
   * A guest can make up what it reports, so on any port but `RDP_PORT` cloud
   * metadata services and the networks of the host's containers are refused
   * too, and an address that only the guest's agent names counts once the host
   * sees the guest there as its neighbour. Over SSH neither the host's own addresses nor its container networks
   * can be told apart, so there a guest can lead the connection to them.
   */
  openGuest(
    ref: MachineRef,
    runId: number,
    port: number,
    signal?: AbortSignal,
  ): Promise<OpenedGuest>;
}
