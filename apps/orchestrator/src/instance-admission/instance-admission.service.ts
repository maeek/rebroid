import { ConflictException, Injectable } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { errorBody } from '../common/errors/error-body';
import {
  InstanceAdmissionDrainTimeoutError,
  type AdmissionWork,
  type InstanceAdmissionPort,
} from './contracts/instance-admission.port';

export { InstanceAdmissionDrainTimeoutError };

/** How long close() waits for admitted work by default. */
const defaultAdmissionDrainTimeoutMs = 120_000;

/** How admitted operations without their own label are named. */
const admittedLabels: Record<AdmissionWork, string> = {
  device_start: 'a device start',
  device_change: 'a device change',
  vm_change: 'a virtual machine change',
  workflow_run: 'a workflow run being queued',
  upload: 'an upload',
  backup: 'a backup',
};

/**
 * Process-wide admission for new work. A restore closes it, waits for
 * admitted work and the work it started to settle, and reopens it if the
 * restore is abandoned.
 */
@Injectable()
export class InstanceAdmissionService implements InstanceAdmissionPort {
  private open = true;
  /** Settles with the work; the value names it. */
  private readonly pending = new Map<Promise<void>, string>();
  private readonly reopenListeners: Array<() => void> = [];

  get state() {
    return this.open ? ('open' as const) : ('closed' as const);
  }

  assertOpen(work: AdmissionWork) {
    if (this.open) return;
    throw new ConflictException(
      errorBody(
        'restore_in_progress',
        'A restore is in progress. Try again after Rebroid restarts.',
        { retryable: true, work },
      ),
    );
  }

  async admit<T>(work: AdmissionWork, operation: () => Promise<T>): Promise<T> {
    this.assertOpen(work);
    const pending = operation();
    this.track(work, admittedLabels[work], pending);
    return pending;
  }

  track(_work: AdmissionWork, label: string, running: Promise<unknown>) {
    const settled = running.then(
      () => undefined,
      () => undefined,
    );
    this.pending.set(settled, label);
    void settled.finally(() => this.pending.delete(settled));
  }

  async close({
    timeoutMs = defaultAdmissionDrainTimeoutMs,
  }: { timeoutMs?: number } = {}) {
    this.open = false;
    if (this.pending.size === 0) return;
    const timer = new AbortController();
    const expired = delay(timeoutMs, false, { signal: timer.signal }).catch(
      () => false,
    );
    try {
      // Admitted work can start more tracked work while it settles.
      while (this.pending.size > 0) {
        const drained = Promise.all(this.pending.keys()).then(() => true);
        if (!(await Promise.race([drained, expired])))
          throw new InstanceAdmissionDrainTimeoutError([
            ...this.pending.values(),
          ]);
      }
    } finally {
      timer.abort();
    }
  }

  reopen() {
    this.open = true;
    for (const listener of this.reopenListeners) listener();
  }

  onReopen(listener: () => void) {
    this.reopenListeners.push(listener);
  }
}
