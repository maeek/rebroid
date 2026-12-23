import type { OperationDeadline } from '../../common/operation-deadline';

export const DEVICE_RUNTIME_OBSERVATION = Symbol('DEVICE_RUNTIME_OBSERVATION');

/** How a managed machine's runtime is addressed by its backend. */
export interface DeviceRuntimeRef {
  applicationId: string;
  /** The kind of machine the runtime belongs to; absent means `android`. */
  kind?: string;
  /** The backend's runtime id. Docker uses the full container id. */
  runtimeId: string;
  /** The device network the observed address belongs to. */
  networkName: string;
}

/**
 * `running`: settled and live. `stopped`: absent or settled and not running.
 * `transitioning`: anything else, such as paused, restarting or dead.
 */
export type DeviceRuntimePhase = 'running' | 'stopped' | 'transitioning';

/** The lifecycle facts a device's runtime reports. */
export interface DeviceRuntimeState {
  exists: boolean;
  running: boolean;
  status: string | null;
  exitCode: number | null;
  oomKilled: boolean;
  error: string | null;
  startedAt?: string | null;
  finishedAt: string | null;
}

export interface DeviceRuntimeObservation extends DeviceRuntimeState {
  /** The runtime is the one Rebroid created for this machine. */
  identityVerified: boolean;
  /** Started and not restarting. Paused runtimes count as running. */
  running: boolean;
  phase: DeviceRuntimePhase;
  paused: boolean;
  startedAt: string | null;
  /** The runtime's IPv4 address on the device network. */
  address: string | null;
}

export interface DeviceRuntimeObservationOptions {
  signal?: AbortSignal;
  deadline?: OperationDeadline;
  /** Observes admission to the backend; must not affect the observation. */
  onDispatched?: () => void;
}

/**
 * Reads the live state of a managed device's runtime. A missing runtime is an
 * observation, not an error; transport failures reject.
 */
export interface DeviceRuntimeObservationPort {
  observe(
    ref: DeviceRuntimeRef,
    options?: DeviceRuntimeObservationOptions,
  ): Promise<DeviceRuntimeObservation>;
}

export const missingDeviceRuntime: DeviceRuntimeObservation = Object.freeze({
  exists: false,
  identityVerified: false,
  running: false,
  phase: 'stopped',
  paused: false,
  status: null,
  exitCode: null,
  oomKilled: false,
  error: null,
  startedAt: null,
  finishedAt: null,
  address: null,
});
