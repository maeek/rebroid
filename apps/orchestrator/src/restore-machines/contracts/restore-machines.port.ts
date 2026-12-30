/** A list the owning modules add to when they are constructed. */
export const RESTORE_MACHINES = Symbol('RESTORE_MACHINES');

/** A machine that runs from Rebroid's own state, which a restore replaces. */
export interface RestoreMachine {
  id: string;
  name: string;
  /** False only when it is stopped and nothing is changing it. */
  running: boolean;
  /** Whether stopping it now deletes files. */
  losesFiles: boolean;
}

/** The machines of one kind. A restore stops the running ones first, and starts them again when it is abandoned. */
export interface RestoreMachines {
  readonly kind: 'android' | 'container-workspace';
  list(): Promise<RestoreMachine[]>;
  /** Stops the machine as its Stop button does, and waits for it. Works while no new work is admitted. */
  stopAndWait(id: string, signal: AbortSignal): Promise<void>;
  /** Starts it as it was, within the limits of its owner. */
  start(id: string): Promise<void>;
}
