import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import type { OperationDeadline } from '../../common/operation-deadline';

export const DEVICE_GUEST_SHELL = Symbol('DEVICE_GUEST_SHELL');

export interface GuestCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface GuestCommandFailure {
  message: string;
  command: string[];
  exitCode: number | null;
  stdout: string | null;
  stderr: string | null;
}

/** A guest command that exited non-zero; answered as a conflict over HTTP. */
export class GuestCommandFailedException extends RequestRejectedError {
  constructor(readonly details: GuestCommandFailure) {
    super('conflict', details.message);
    this.name = 'GuestCommandFailedException';
  }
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
 * non-zero rejects with a `GuestCommandFailedException` carrying its output.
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
