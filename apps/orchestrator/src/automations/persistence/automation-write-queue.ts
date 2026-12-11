import { SerialQueue } from '../../common/serial-queue';

/**
 * One FIFO shared by the run, run-event and webhook write transactions.
 *
 * `SqliteAdmission` already gives each transaction exclusive use of the SQLite
 * connection. This queue sits above it and keeps these writers in call order,
 * so run and event sequences are committed in the order they were requested.
 *
 * Nested use is not allowed: calling `run` (or a repository method that uses
 * it) from inside a queued operation waits for the outer operation and
 * deadlocks. Use the `...InTransaction` methods with the current manager
 * instead.
 */
export const AUTOMATION_WRITE_QUEUE = Symbol('AUTOMATION_WRITE_QUEUE');

export type AutomationWriteQueue = SerialQueue;

export const automationWriteQueueProvider = {
  provide: AUTOMATION_WRITE_QUEUE,
  useFactory: (): AutomationWriteQueue => new SerialQueue(),
};
