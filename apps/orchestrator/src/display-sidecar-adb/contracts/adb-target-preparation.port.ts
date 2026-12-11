import type { ViewerTargetStatus } from '../../device-runtime/contracts/viewer-target-status';
import type { OperationDeadline } from '../../common/operation-deadline';

/**
 * `interactive` also wakes the screen and keeps it on for a viewer.
 * `transport` only establishes the ADB transport.
 */
export type AdbTargetPreparation = 'interactive' | 'transport';

export const ADB_TARGET_PREPARATION = Symbol('ADB_TARGET_PREPARATION');

/** Connects the display sidecar's ADB client to a device's ADB endpoint. */
export interface AdbTargetPreparationPort {
  /**
   * Reuses a healthy transport or connects a new one. Failures are reported
   * in the status; cancellation and deadline expiry reject.
   */
  connectAdb(
    adbHost: string,
    adbPort: number,
    deadline?: OperationDeadline,
    signal?: AbortSignal,
    purpose?: AdbTargetPreparation,
  ): Promise<ViewerTargetStatus>;
}
