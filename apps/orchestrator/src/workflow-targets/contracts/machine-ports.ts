import {
  isAwaitedState,
  type AwaitedMachineState,
  type awaitedStates,
} from '@rebroid/core/automation/target-capabilities';

/** How work on a target ended when it did not succeed. */
export type TargetFailureOutcome =
  'not_found' | 'unsupported' | 'failed' | 'uncertain';

/**
 * Work on a target that failed. The message is safe to show. `uncertain` means
 * that the work was sent and may have been done: nobody repeats it. `data` is
 * what the step still found out, and is kept in its result. `timedOut` means that
 * a wait of the work ran out, which a step can handle apart from other failures.
 */
export class TargetOperationError extends Error {
  readonly data?: Record<string, unknown>;
  readonly timedOut: boolean;

  constructor(
    message: string,
    readonly outcome: TargetFailureOutcome,
    {
      data,
      timedOut = false,
      ...options
    }: ErrorOptions & {
      data?: Record<string, unknown>;
      timedOut?: boolean;
    } = {},
  ) {
    super(message, options);
    this.data = data;
    this.timedOut = timedOut;
  }
}

/**
 * How work on a target failed. A client that also answers requests throws an
 * HTTP error and says this in its cause.
 */
export const targetFailureOf = (error: unknown) => {
  if (error instanceof TargetOperationError) return error;
  return error instanceof Error && error.cause instanceof TargetOperationError
    ? error.cause
    : undefined;
};

/** Why the signal of a step aborts when the time limit of the step passes. */
export class StepTimeLimitError extends TargetOperationError {
  override readonly name = 'TimeoutError';
  constructor(readonly timeoutMs: number) {
    super(`Step timed out after ${timeoutMs}ms.`, 'uncertain');
  }
}

/**
 * The time limit of a step passed while its work was under way. A port that
 * knows what this left behind rejects with it as soon as the signal aborts, and
 * the step then says that instead of the general text.
 */
export class StepExpiredError extends TargetOperationError {}

/** `already-off`: nothing was sent. `off`: it is off now. `requested`: the guest was asked and may still run. */
export type MachineStopResult = 'already-off' | 'off' | 'requested';

/** `restarted`: it runs again. `requested`: the guest was asked and may not have begun. */
type MachineRestartResult = 'restarted' | 'requested';

/**
 * Switches a machine. The signal keeps an operation from being sent; one that
 * was sent is waited for, because nobody could tell otherwise what it did.
 */
export interface MachinePowerPort {
  /** Does nothing on a machine that runs. */
  start(signal?: AbortSignal): Promise<{ alreadyRunning: boolean }>;
  /** Shuts the machine down. For a virtual machine it returns when the request was accepted. */
  shutdown(signal?: AbortSignal): Promise<MachineStopResult>;
  forceOff(
    signal?: AbortSignal,
  ): Promise<Exclude<MachineStopResult, 'requested'>>;
  /** Restarts the machine. For a virtual machine it returns when the request was accepted. */
  restart(signal?: AbortSignal): Promise<MachineRestartResult>;
  /** Freezes the machine and keeps its memory. */
  pause(signal?: AbortSignal): Promise<{ alreadyPaused: boolean }>;
  /** Lets a paused machine go on. */
  resume(signal?: AbortSignal): Promise<{ alreadyRunning: boolean }>;
}

/** Restarts a machine at once, as its reset button would. */
export interface MachineResetPort {
  reset(signal?: AbortSignal): Promise<void>;
}

/** The state of a machine as its host reports it now. */
export interface MachineReading {
  state: 'running' | 'paused' | 'shut-off' | 'restarting' | 'other';
  /** Null for a machine without a health check. */
  health: 'healthy' | 'unhealthy' | 'starting' | null;
}

export interface MachineStatePort {
  read(signal?: AbortSignal): Promise<MachineReading>;
  /** Returns once the machine was seen in the state. Fails when `timeoutMs` passes first. */
  waitFor(
    state: AwaitedMachineState,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<void>;
}

/** The recovery points of a machine. The signal works as it does for the power of a machine. */
export interface MachineSnapshotPort {
  /** Fails when the machine has a snapshot of that name. */
  create(
    snapshot: { name: string; description?: string },
    signal?: AbortSignal,
  ): Promise<void>;
  /** Returns the machine to a snapshot. Its current state is lost. */
  revert(name: string, signal?: AbortSignal): Promise<void>;
  /** Removes a snapshot. The machine and its current state stay as they are. */
  delete(name: string, signal?: AbortSignal): Promise<void>;
}

/** A state from another step's result is only known here. Returns it when machines of the kind can have it. */
export const requireAwaitedState = <Kind extends keyof typeof awaitedStates>(
  kind: Kind,
  state: AwaitedMachineState,
): (typeof awaitedStates)[Kind][number] => {
  if (isAwaitedState(kind, state)) return state;
  throw new TargetOperationError(
    `This machine cannot be waited for with the state "${state}".`,
    'unsupported',
  );
};
