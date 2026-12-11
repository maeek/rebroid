import type { OperationDeadline } from '../../common/operation-deadline';

export const DEVICE_RUNTIME_LIFECYCLE = Symbol('DEVICE_RUNTIME_LIFECYCLE');

interface DeviceRuntimeLifecycleOptions {
  deadline?: OperationDeadline;
  signal?: AbortSignal;
  /** Observes admission after queue residence; must not affect behavior. */
  onDispatched?: () => void;
}

interface DeviceRuntimeRemoveOptions {
  force?: boolean;
  removeVolumes?: boolean;
  maxAttempts?: number;
  retryDelayMs?: number;
  /** Refuse to remove a runtime that belongs to another device. */
  applicationId?: string;
}

/**
 * Starts, stops, removes and reads the output of a device's runtime. Runtime
 * ids are the ones stored for the device. The method names follow the
 * backend's lifecycle service so the binding is an alias (`useExisting`).
 * Callers hold the device's reservation and verify runtime identity first.
 */
export interface DeviceRuntimeLifecyclePort {
  startContainer(
    runtimeId: string,
    options?: DeviceRuntimeLifecycleOptions,
  ): Promise<void>;
  stopContainer(runtimeId: string, timeoutSeconds?: number): Promise<void>;
  removeContainer(
    runtimeId: string,
    options?: DeviceRuntimeRemoveOptions,
  ): Promise<void>;
  /** Removes the runtime with the device's stored runtime name, if any. */
  removeContainerByName(
    runtimeName: string,
    applicationId?: string,
  ): Promise<void>;
  /** Reads at most `maxBytes` of the log tail; a larger tail rejects. */
  getBoundedContainerLogs(
    runtimeId: string,
    tail: number,
    maxBytes: number,
    options?: DeviceRuntimeLifecycleOptions,
  ): Promise<string>;
}
