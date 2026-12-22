/** How work on a target ended when it did not succeed. */
export type TargetFailureOutcome =
  'not_found' | 'unsupported' | 'failed' | 'uncertain';

/**
 * Work on a target that failed. The message is safe to show. `uncertain` means
 * that the work was sent and may have been done: nobody repeats it.
 */
export class TargetOperationError extends Error {
  constructor(
    message: string,
    readonly outcome: TargetFailureOutcome,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/**
 * Switches a machine. The signal keeps an operation from being sent; one that
 * was sent is waited for, because nobody could tell otherwise what it did.
 */
export interface MachinePowerPort {
  /** Does nothing on a machine that runs. */
  start(signal?: AbortSignal): Promise<{ alreadyRunning: boolean }>;
  /** Asks the guest to shut down. Returns when the request was accepted, before the machine is off. */
  shutdown(signal?: AbortSignal): Promise<void>;
  forceOff(signal?: AbortSignal): Promise<void>;
  /** Asks the guest to restart. Returns when the request was accepted. */
  restart(signal?: AbortSignal): Promise<void>;
}

/** The states a workflow can wait for. `guest-agent`: the agent inside the guest answers. */
export const awaitedMachineStates = [
  'running',
  'shut-off',
  'guest-agent',
] as const;
export type AwaitedMachineState = (typeof awaitedMachineStates)[number];

export interface MachineStatePort {
  /** Returns once the machine was seen in the state. Fails when `timeoutMs` passes first. */
  waitFor(
    state: AwaitedMachineState,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<void>;
}
