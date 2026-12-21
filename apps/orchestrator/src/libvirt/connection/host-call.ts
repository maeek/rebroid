import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { Logger } from '@nestjs/common';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
} from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type { CallPool } from './call-pool';
import { mapLibvirtError, rawErrorDetail } from './error-mapping';

const READ_DEADLINE_MS = 10_000;
const LIFECYCLE_DEADLINE_MS = 30_000;

/** @public */
export type HostCallKind = 'read' | 'lifecycle';

export interface HostCallOptions {
  /** The libvirt procedure, for example `connectListAllDomains`. A metrics label: keep it a constant. */
  procedure: string;
  /**
   * Picks the deadline, 10 s for reads and 30 s for lifecycle calls, and the
   * pool's limit: many reads share a connection, lifecycle calls only a few.
   * `read` is only for calls the daemon answers from its own state.
   */
  kind: HostCallKind;
  /** Aborting stops the wait; the daemon still finishes the call. */
  signal?: AbortSignal;
  /** Replaces the deadline of `kind`. The deadline counts queue time. */
  deadlineMs?: number;
  /**
   * `pool` (default) for everything. `event` runs on the event connection and
   * is only for the quick reads of a full resync; never run slow calls there.
   */
  lane?: 'pool' | 'event';
}

/** What a call function receives: the connection's client and a signal that ends at the deadline or abort. Pass `{ signal }` to the client call. */
export type HostCallFunction<T> = (
  client: LibvirtClient,
  signal: AbortSignal,
) => Promise<T>;

/** What the call wrapper reports. The libvirt module's metrics implement it. */
export interface CallObserver {
  call(
    hostId: HostId,
    procedure: string,
    outcome: 'ok' | 'aborted' | LibvirtErrorKind,
    seconds: number,
  ): void;
}

class CallDeadlineError extends Error {
  override name = 'CallDeadlineError';

  constructor() {
    super('Call deadline exceeded.');
  }
}

const logger = new Logger('LibvirtCalls');

/**
 * The one way adapter code calls libvirt. It applies the deadline (queue time
 * included), honours the caller's abort signal, maps every failure to a
 * `LibvirtAdapterError` and logs the raw detail. A call the caller aborted
 * rethrows the caller's own abort reason instead.
 */
export const runHostCall = async <T>(
  pool: CallPool,
  hostId: HostId,
  options: HostCallOptions,
  fn: HostCallFunction<T>,
  observer: CallObserver,
): Promise<T> => {
  const { signal: callerSignal } = options;
  if (callerSignal?.aborted) throw callerSignal.reason;
  const deadlineMs =
    options.deadlineMs ??
    (options.kind === 'lifecycle' ? LIFECYCLE_DEADLINE_MS : READ_DEADLINE_MS);
  const call = new AbortController();
  const timer = setTimeout(
    () => call.abort(new CallDeadlineError()),
    deadlineMs,
  );
  const onCallerAbort = () => call.abort(callerSignal?.reason);
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  const startedAt = performance.now();
  const seconds = () => (performance.now() - startedAt) / 1000;
  try {
    const value = await pool.run(fn, call.signal, options.kind);
    observer.call(hostId, options.procedure, 'ok', seconds());
    return value;
  } catch (error) {
    if (callerSignal?.aborted) {
      observer.call(hostId, options.procedure, 'aborted', seconds());
      throw callerSignal.reason;
    }
    const mapped =
      call.signal.aborted && call.signal.reason instanceof CallDeadlineError
        ? new LibvirtAdapterError('Timeout')
        : mapLibvirtError(error);
    if (!(error instanceof LibvirtAdapterError)) {
      logger.warn(
        `${options.procedure} on host ${hostId} failed (${mapped.kind}): ${rawErrorDetail(error)}`,
      );
    }
    observer.call(hostId, options.procedure, mapped.kind, seconds());
    throw mapped;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
};
