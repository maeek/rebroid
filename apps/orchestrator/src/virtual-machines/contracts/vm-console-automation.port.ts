import type { MachineRef } from '../../libvirt/contracts/libvirt-host';

/**
 * Injection token for the automation console. The virtual machines module
 * binds it and exports it. It is staged for automations and has no consumer
 * outside this module yet; do not remove it as dead code.
 */
export const VM_CONSOLE_AUTOMATION = Symbol('VM_CONSOLE_AUTOMATION');

/** A key press or release. `code` is a `KeyboardEvent.code` name, as noVNC uses. */
export interface VmConsoleKeyEvent {
  readonly code: string;
  readonly down: boolean;
}

/** The resolution steps work in, whatever the guest's framebuffer is. */
export interface VmConsoleResolution {
  readonly width: number;
  readonly height: number;
}

/**
 * Why a lease ended: `released` by its holder, or the run it was bound to
 * ended (`machine_stopped`: stopped, undefined or in a new run;
 * `upstream_failed`: the machine's VNC connection or its host failed;
 * `revoked`: virtual machines were turned off; `closed`: Rebroid is shutting
 * down).
 */
export type VmConsoleEndReason =
  'released' | 'machine_stopped' | 'upstream_failed' | 'revoked' | 'closed';

export interface VmConsoleAcquireOptions {
  /** The resolution the steps see. Every lease on one machine must ask for the same one. */
  resolution: VmConsoleResolution;
  /** `block` drops the viewers' key and pointer input on the machine while leased. */
  viewerInput: 'allow' | 'block';
  /** Pause between key events of this lease, in milliseconds. Default: `VM_CONSOLE_KEY_PACING_MS`. */
  keyPacingMs?: number;
  signal?: AbortSignal;
}

export interface VmConsoleTypeTextOptions {
  /** The key events that paste in the guest. Default Ctrl+V. */
  pasteChord?: readonly VmConsoleKeyEvent[];
  signal?: AbortSignal;
}

export interface VmConsoleClipboard {
  /** The guest's clipboard text; an empty string when the guest has none to give. */
  read(signal?: AbortSignal): Promise<string>;
  write(text: string, signal?: AbortSignal): Promise<void>;
}

/** One automation's hold on a machine's console. Leases on a machine share one RFB connection. */
export interface VmConsoleLease {
  /** The resolution steps see. */
  readonly resolution: VmConsoleResolution;
  /**
   * `native`: the guest's screen has this resolution. `scaled`: it has
   * another one, and screenshots and pointer coordinates are mapped between
   * the two. A guest-side size change while leased switches to `scaled`.
   */
  readonly mode: 'native' | 'scaled';
  screenshot(
    signal?: AbortSignal,
  ): Promise<{ png: Buffer; width: number; height: number }>;
  /** Sends the events in order, paced. A combination is an explicit down and up sequence. */
  keys(
    sequence: readonly VmConsoleKeyEvent[],
    signal?: AbortSignal,
  ): Promise<void>;
  /**
   * Types `text` with the machine's keyboard layout. Characters no key
   * produces are pasted. Fails with `text_untypable`, before sending
   * anything, when some need pasting and the clipboard is unavailable.
   */
  typeText(text: string, options?: VmConsoleTypeTextOptions): Promise<void>;
  /** `x` and `y` are in the lease's resolution. Buttons: bit 0 left, 1 middle, 2 right, 3 and 4 wheel. */
  pointer(
    event: { x: number; y: number; buttons: number },
    signal?: AbortSignal,
  ): Promise<void>;
  /** Null unless the machine's console reports a connected guest agent right now. */
  clipboard(): Promise<VmConsoleClipboard | null>;
  /** Settles (never rejects) when the lease ends. */
  readonly ended: Promise<VmConsoleEndReason>;
  /** Ends the lease; the last one closes the connection and restores the size. Safe to call twice. */
  release(): Promise<void>;
}

export interface VmConsoleAutomationPort {
  /**
   * Takes a lease on a running machine's console. The caller has authorized
   * its run already; the console checks no user. Fails with a
   * `VmConsoleAutomationError`, or a `LibvirtAdapterError` when the machine
   * or its host cannot be reached.
   */
  acquire(
    ref: MachineRef,
    options: VmConsoleAcquireOptions,
  ): Promise<VmConsoleLease>;
}

/** Why the automation console refused. */
export type VmConsoleAutomationErrorCode =
  /** Another lease on the machine holds a different resolution. */
  | 'console_resolution_conflict'
  /** Some characters need the clipboard and it is unavailable. `characters` lists them. */
  | 'text_untypable'
  /** The machine is not running, or its console is not ready. */
  | 'console_unavailable'
  /** The most automation connections are open. */
  | 'automation_limit'
  /** Virtual machines are turned off. */
  | 'feature_disabled'
  /** The lease ended or was released. */
  | 'lease_ended'
  /** The key code is not one Rebroid can send. */
  | 'unknown_key'
  /** A resolution, coordinate or option is out of range. */
  | 'invalid_argument'
  /** The clipboard failed while it was in use. */
  | 'clipboard_failed';

/** A refusal of the automation console. Messages never carry upstream text. */
export class VmConsoleAutomationError extends Error {
  constructor(
    readonly code: VmConsoleAutomationErrorCode,
    message: string,
    /** For `text_untypable`: the distinct characters that cannot be typed. */
    readonly characters: readonly string[] = [],
  ) {
    super(message);
    this.name = 'VmConsoleAutomationError';
  }
}
