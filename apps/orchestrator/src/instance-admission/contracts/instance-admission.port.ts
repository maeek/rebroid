export const INSTANCE_ADMISSION = Symbol('INSTANCE_ADMISSION');

/** The kinds of new work a restore stops admitting. Device Stop is never gated. */
export type AdmissionWork =
  'device_start' | 'device_change' | 'workflow_run' | 'upload' | 'backup';

export interface InstanceAdmissionPort {
  readonly state: 'open' | 'closed';
  /** Throws ConflictException(errorBody('restore_in_progress', ..., { retryable: true })) when closed. */
  assertOpen(work: AdmissionWork): void;
  /** Admits the operation (assertOpen) and tracks it until it settles. */
  admit<T>(work: AdmissionWork, operation: () => Promise<T>): Promise<T>;
  /** Closes admission and waits for admitted operations to settle, up to timeoutMs (then throws and stays closed; the caller reopens). */
  close(options?: { timeoutMs?: number }): Promise<void>;
  reopen(): void;
}
