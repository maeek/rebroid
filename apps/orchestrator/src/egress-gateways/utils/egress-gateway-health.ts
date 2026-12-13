import type { DockerEgressAdapterHealth } from '../../docker/contracts/docker-egress-adapter.port';
import type { EgressGatewayState } from '../contracts/egress-gateways.port';

/** How long an adapter may be unhealthy before the gateway counts as down. */
const EGRESS_UNHEALTHY_GRACE_MS = 30_000;
/** A status file older than this means the adapter stopped checking its rules. */
const STALE_STATUS_MS = 60_000;

export interface EgressGatewayHealth {
  state: EgressGatewayState;
  /** When the adapter was last started or last lost health; null while healthy. */
  unhealthySince: number | null;
}

export type EgressGatewayObservation =
  | { kind: 'container-stopped' }
  | { kind: 'adapter-started' }
  | { kind: 'adapter-failed' }
  | { kind: 'adapter'; healthy: boolean };

export const initialEgressGatewayHealth = (): EgressGatewayHealth => ({
  state: 'reconnecting',
  unhealthySince: null,
});

export const observeEgressGateway = (
  current: EgressGatewayHealth,
  observation: EgressGatewayObservation,
  now: number,
): EgressGatewayHealth => {
  switch (observation.kind) {
    case 'container-stopped':
      return { state: 'container-stopped', unhealthySince: null };
    case 'adapter-started':
      return { state: 'reconnecting', unhealthySince: now };
    case 'adapter-failed':
      return {
        state: 'tunnel-down',
        unhealthySince: current.unhealthySince ?? now,
      };
    case 'adapter': {
      if (observation.healthy)
        return { state: 'connected', unhealthySince: null };
      const since = current.unhealthySince ?? now;
      return {
        state:
          now - since >= EGRESS_UNHEALTHY_GRACE_MS
            ? 'tunnel-down'
            : 'reconnecting',
        unhealthySince: since,
      };
    }
  }
};

/** Running with its rules, forwarding, a default route into the tunnel and a reply route back, recently checked. */
export const isEgressAdapterHealthy = (
  adapter: DockerEgressAdapterHealth,
  now: number,
) => {
  const { status } = adapter;
  if (adapter.state !== 'running' || adapter.health === 'unhealthy')
    return false;
  if (
    !status?.rules ||
    !status.forwarding ||
    !status.replyRoute ||
    status.route !== 'tunnel'
  )
    return false;
  const checkedAt = Date.parse(status.checkedAt);
  return Number.isFinite(checkedAt) && now - checkedAt <= STALE_STATUS_MS;
};
