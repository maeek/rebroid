import type {
  ActDone,
  ActLine,
  ActRequest,
} from '@rebroid/core/automation/management/act-contract';

export const MANAGEMENT_GATEWAY = Symbol('MANAGEMENT_GATEWAY');

export type ActProgress = Omit<Extract<ActLine, { state: 'working' }>, 'state'>;

export interface ActOptions {
  /** The step only reads, so a lost answer leaves nothing behind. */
  reads: boolean;
  /** Ends the request itself. Web may still finish what it began. */
  signal: AbortSignal;
  onProgress: (progress: ActProgress) => void;
}

/** Has web do a management step for the account of a run. */
export interface ManagementGateway {
  /**
   * Resolves when web says that the step is done. Rejects with a
   * `TargetOperationError`, which is `uncertain` when the step may have been
   * done all the same. Never asks twice.
   */
  act(request: ActRequest, options: ActOptions): Promise<ActDone>;
}
