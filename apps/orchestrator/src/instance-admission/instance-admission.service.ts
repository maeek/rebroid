import { ConflictException, Injectable } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { errorBody } from '../common/errors/error-body';
import type {
  AdmissionWork,
  InstanceAdmissionPort,
} from './contracts/instance-admission.port';

/** How long close() waits for admitted work by default. */
const defaultAdmissionDrainTimeoutMs = 120_000;

export class InstanceAdmissionDrainTimeoutError extends Error {
  constructor(readonly pending: number) {
    super(
      `${pending} admitted operation${pending === 1 ? '' : 's'} did not finish in time.`,
    );
  }
}

/**
 * Process-wide admission for new work. A restore closes it, waits for admitted
 * work to settle, and reopens it if the restore is abandoned.
 */
@Injectable()
export class InstanceAdmissionService implements InstanceAdmissionPort {
  private open = true;
  private readonly admitted = new Set<Promise<void>>();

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
    const settled = pending.then(
      () => undefined,
      () => undefined,
    );
    this.admitted.add(settled);
    void settled.finally(() => this.admitted.delete(settled));
    return pending;
  }

  async close({
    timeoutMs = defaultAdmissionDrainTimeoutMs,
  }: { timeoutMs?: number } = {}) {
    this.open = false;
    if (this.admitted.size === 0) return;
    const timer = new AbortController();
    const drained = Promise.all(this.admitted).then(() => true);
    const expired = delay(timeoutMs, false, { signal: timer.signal }).catch(
      () => false,
    );
    try {
      if (!(await Promise.race([drained, expired])))
        throw new InstanceAdmissionDrainTimeoutError(this.admitted.size);
    } finally {
      timer.abort();
    }
  }

  reopen() {
    this.open = true;
  }
}
