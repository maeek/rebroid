import type { OperationDeadline } from '../../common/operation-deadline';

export const DEVICE_GUEST_SHELL = Symbol('DEVICE_GUEST_SHELL');

export interface GuestCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface DeviceGuestShellOptions {
  deadline?: OperationDeadline;
  signal?: AbortSignal;
  /** Observes admission after queue residence; must not affect behavior. */
  onDispatched?: () => void;
  /** Stop waiting for a read-only command after this long. */
  timeoutMs?: number;
  /** Bound a mutating command inside the guest and wait for it to stop. */
  guestTimeoutMs?: number;
}

/**
 * Runs commands in the Android guest of a device runtime, as its root shell.
 * The runtime ID is the one stored for the device. A command that exits
 * non-zero rejects; the rejection carries its output.
 */
export interface DeviceGuestShellPort {
  run(
    runtimeId: string,
    command: string[],
    options?: DeviceGuestShellOptions,
  ): Promise<void>;
  runWithOutput(
    runtimeId: string,
    command: string[],
    options?: DeviceGuestShellOptions,
  ): Promise<GuestCommandResult>;
}
