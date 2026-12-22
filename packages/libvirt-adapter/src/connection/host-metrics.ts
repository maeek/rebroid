import type { HostId, HostState } from '../contracts/libvirt-host';
import type { CallObserver } from './host-call';
import type { PoolStats } from './call-pool';
import type { HostLane } from './host-lanes';

/** What the host connections report. */
export interface HostMetricsSink extends CallObserver {
  hostState(hostId: HostId, state: HostState['state']): void;
  /** In-flight and queued calls on one of the host's lanes. */
  pool(hostId: HostId, stats: PoolStats, lane: HostLane): void;
  /** Drops a removed host's series. */
  forget(hostId: HostId): void;
}

export const noHostMetrics: HostMetricsSink = {
  hostState: () => undefined,
  pool: () => undefined,
  forget: () => undefined,
  call: () => undefined,
};
