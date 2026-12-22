import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { adapterLogger } from '../log';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
} from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type { CallPool, PoolTask } from './call-pool';
import { mapLibvirtError, rawErrorDetail } from './error-mapping';
import { laneDeadlineMs, type HostLane } from './host-lanes';

export interface HostCallOptions {
  /** The libvirt procedure, for example `connectListAllDomains`. A metrics label: keep it a constant. */
  procedure: string;
  /** Picks the connections and the deadline. */
  lane: HostLane;
  /**
   * The machine, network or pool the call is about, by UUID, or a fixed key.
   * Needed for every lane but `events` and `read`, which run one call per
   * subject at a time, and for a read that uses `slow`.
   */
  subject?: string;
  /** Aborting stops the wait; the daemon still finishes the call. */
  signal?: AbortSignal;
  /** Replaces the deadline of the lane. The deadline counts queue time. */
  deadlineMs?: number;
}

/** Runs one call of a read on the slow lane, for the read's subject and within its deadline. */
export type SlowCall = <T>(call: PoolTask<T>) => Promise<T>;

/** What a call function receives: the connection's client and a signal that ends at the deadline or abort. Pass `{ signal }` to the client call. */
export type HostCallFunction<T> = (
  client: LibvirtClient,
  signal: AbortSignal,
  slow: SlowCall,
) => Promise<T>;

/** The calls of one host, as the adapter's services see them. */
export interface HostCalls {
  /** One libvirt call on a lane, with a deadline, abort and error mapping. */
  call<T>(options: HostCallOptions, fn: HostCallFunction<T>): Promise<T>;
  /** A connection outside the lanes, for one long data stream. The caller closes it. */
  openDedicatedClient(signal?: AbortSignal): Promise<LibvirtClient>;
}

/** What the call wrapper reports. */
export interface CallObserver {
  call(
    hostId: HostId,
    procedure: string,
    outcome: 'ok' | 'aborted' | LibvirtErrorKind,
    seconds: number,
  ): void;
}

const logger = adapterLogger('LibvirtCalls');

/**
 * The one way adapter code calls libvirt. It applies the deadline (queue time
 * included), honours the caller's abort signal, maps every failure to a
 * `LibvirtAdapterError` and logs the raw detail. A call the caller aborted
 * rethrows the caller's own abort reason instead. A deadline that passes
 * while something still waits for a place on its lane has the reason
 * `host_busy`: a change was then never sent.
 */
export const runHostCall = async <T>(
  lanes: Readonly<Record<HostLane, Pick<CallPool, 'run'>>>,
  hostId: HostId,
  options: HostCallOptions,
  fn: HostCallFunction<T>,
  observer: CallObserver,
): Promise<T> => {
  const { procedure, lane, subject, signal: callerSignal } = options;
  if (callerSignal?.aborted) throw callerSignal.reason;
  const deadlineMs = options.deadlineMs ?? laneDeadlineMs(lane);
  const call = new AbortController();
  let queued = 0;
  const run = async <R>(on: HostLane, task: PoolTask<R>): Promise<R> => {
    let started = false;
    queued += 1;
    try {
      return await lanes[on].run(
        (client, signal) => {
          started = true;
          queued -= 1;
          return task(client, signal);
        },
        { signal: call.signal, subject },
      );
    } finally {
      if (!started) queued -= 1;
    }
  };
  const slow: SlowCall = (task) => run('slow', task);
  const timer = setTimeout(() => {
    const reason = queued > 0 ? 'host_busy' : undefined;
    logger.warn(
      `${procedure} on host ${hostId} exceeded its deadline of ${deadlineMs} ms${reason ? ' before it was sent' : ''}`,
    );
    call.abort(new LibvirtAdapterError('Timeout', undefined, reason));
  }, deadlineMs);
  const onCallerAbort = () => call.abort(callerSignal?.reason);
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  const startedAt = performance.now();
  const seconds = () => (performance.now() - startedAt) / 1000;
  try {
    const value = await run(lane, (client, signal) => fn(client, signal, slow));
    observer.call(hostId, procedure, 'ok', seconds());
    return value;
  } catch (error) {
    if (callerSignal?.aborted) {
      observer.call(hostId, procedure, 'aborted', seconds());
      throw callerSignal.reason;
    }
    const mapped = mapLibvirtError(error);
    if (!(error instanceof LibvirtAdapterError)) {
      logger.warn(
        `${procedure} on host ${hostId} failed (${mapped.kind}): ${rawErrorDetail(error)}`,
      );
    }
    observer.call(hostId, procedure, mapped.kind, seconds());
    throw mapped;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
};
