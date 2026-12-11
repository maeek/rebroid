import type { GuestCommandResult } from '../../device-runtime/contracts/device-guest-shell.port';
import type { ViewerTargetStatus } from '../../device-runtime/contracts/viewer-target-status';
import type { OperationDeadline } from '../../common/operation-deadline';

export interface DockerSidecarShellOptions {
  deadline?: OperationDeadline;
  signal?: AbortSignal;
  /** Stop waiting for a read-only command after this long. */
  timeoutMs?: number;
  /** Bound a mutating command inside the sidecar and wait for it to stop. */
  guestTimeoutMs?: number;
}

/**
 * Runs commands in one started display sidecar. A command that exits non-zero
 * rejects with a `GuestCommandFailedException` carrying its output.
 */
export interface DockerSidecarShell {
  runWithOutput(
    command: string[],
    options?: DockerSidecarShellOptions,
  ): Promise<GuestCommandResult>;
}

export const DOCKER_SIDECAR_SHELL = Symbol('DOCKER_SIDECAR_SHELL');

export interface DockerSidecarShellPort {
  /**
   * Starts the sidecar when needed. Resolves `null` when no sidecar exists and
   * autostart is disabled.
   */
  open(options?: {
    deadline?: OperationDeadline;
    signal?: AbortSignal;
  }): Promise<DockerSidecarShell | null>;
}

const sidecarUnavailableMessage =
  'Display sidecar is not available. Build the sidecar image or disable DISPLAY_SIDECAR_AUTO_START.';

/** The target status reported while no display sidecar is available. */
export const sidecarUnavailableStatus = (): ViewerTargetStatus => ({
  configured: false,
  connected: false,
  message: sidecarUnavailableMessage,
  error: {
    code: 'sidecar_unavailable',
    message: sidecarUnavailableMessage,
    retryable: false,
    exitCode: null,
    command: null,
    stdout: null,
    stderr: null,
  },
});
