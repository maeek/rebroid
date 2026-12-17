export const INSTANCE_ADMISSION = Symbol('INSTANCE_ADMISSION');

/** The kinds of new work a restore stops admitting. Device Stop is never gated. */
export type AdmissionWork =
  | 'device_start'
  | 'device_change'
  | 'vm_change'
  | 'workflow_run'
  | 'upload'
  | 'backup';

/** close() gave up waiting; `pending` names the work still running. */
export class InstanceAdmissionDrainTimeoutError extends Error {
  constructor(readonly pending: readonly string[]) {
    super(`Still running: ${pending.join(', ')}.`);
  }
}

export interface InstanceAdmissionPort {
  readonly state: 'open' | 'closed';
  /** Throws ConflictException(errorBody('restore_in_progress', ..., { retryable: true })) when closed. */
  assertOpen(work: AdmissionWork): void;
  /** Admits the operation (assertOpen) and tracks it until it settles. */
  admit<T>(work: AdmissionWork, operation: () => Promise<T>): Promise<T>;
  /**
   * Tracks work an admitted operation started and left running, such as a
   * workflow run or an image build, until it settles. Call it while the
   * operation is still admitted. `label` names the work for the admin when a
   * restore gives up waiting.
   */
  track(work: AdmissionWork, label: string, running: Promise<unknown>): void;
  /**
   * Closes admission and waits for admitted and tracked work to settle, up to
   * timeoutMs. Then it throws InstanceAdmissionDrainTimeoutError and stays
   * closed; the caller reopens.
   */
  close(options?: { timeoutMs?: number }): Promise<void>;
  reopen(): void;
  /** Calls listener each time admission reopens, so held work can resume. */
  onReopen(listener: () => void): void;
}
