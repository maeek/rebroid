import type { DockerEgressAdapterHealth } from '../../docker/contracts/docker-egress-adapter.port';
import type {
  EgressGatewayProblemCode,
  EgressGatewayState,
} from '../contracts/egress-gateways.port';

/** How long an adapter may be unhealthy before the gateway counts as down. */
const EGRESS_UNHEALTHY_GRACE_MS = 30_000;
/** A status file older than this means the adapter stopped checking its rules. */
const STALE_STATUS_MS = 60_000;

export interface EgressGatewayHealth {
  state: EgressGatewayState;
  /** When the adapter was last started or last lost health; null while healthy. */
  unhealthySince: number | null;
  /** What is happening and what to do next; null while connected. */
  reason: string | null;
  problem: EgressGatewayProblemCode | null;
}

export type EgressGatewayObservation =
  | { kind: 'container-stopped'; reason: string }
  /** Work in progress; shown only while the gateway is reconnecting. */
  | { kind: 'progress'; reason: string }
  | { kind: 'adapter-started' }
  /** `problem` keeps a setup problem the failure is about, such as a failed automatic attach. */
  | { kind: 'failed'; reason: string; problem?: EgressGatewayProblemCode }
  | {
      kind: 'setup-required';
      problem: EgressGatewayProblemCode;
      reason: string;
    }
  | { kind: 'adapter'; healthy: boolean; reason?: string };

const STARTING_REASON =
  'Rebroid is attaching the VPN container to its egress network and starting the egress adapter.';
const ADAPTER_STARTED_REASON =
  'The egress adapter started. Waiting for its first health check, which takes up to 15 seconds.';
const UNHEALTHY_REASON =
  'The egress adapter reports that traffic cannot leave through the tunnel.';

export const initialEgressGatewayHealth = (): EgressGatewayHealth => ({
  state: 'reconnecting',
  unhealthySince: null,
  reason: STARTING_REASON,
  problem: null,
});

export const observeEgressGateway = (
  current: EgressGatewayHealth,
  observation: EgressGatewayObservation,
  now: number,
): EgressGatewayHealth => {
  switch (observation.kind) {
    case 'container-stopped':
      return {
        state: 'container-stopped',
        unhealthySince: null,
        reason: observation.reason,
        problem: null,
      };
    case 'progress':
      return current.state === 'reconnecting'
        ? { ...current, reason: observation.reason }
        : current;
    case 'adapter-started':
      return {
        state: 'reconnecting',
        unhealthySince: now,
        reason: ADAPTER_STARTED_REASON,
        problem: null,
      };
    case 'failed':
      return {
        state: 'failed',
        unhealthySince: current.unhealthySince ?? now,
        reason: observation.reason,
        problem: observation.problem ?? null,
      };
    case 'setup-required':
      return {
        state: 'setup-required',
        unhealthySince: current.unhealthySince ?? now,
        reason: observation.reason,
        problem: observation.problem,
      };
    case 'adapter': {
      if (observation.healthy)
        return {
          state: 'connected',
          unhealthySince: null,
          reason: null,
          problem: null,
        };
      const since = current.unhealthySince ?? now;
      const down = now - since >= EGRESS_UNHEALTHY_GRACE_MS;
      const detail = observation.reason ?? UNHEALTHY_REASON;
      return {
        state: down ? 'tunnel-down' : 'reconnecting',
        unhealthySince: since,
        reason: down
          ? `${detail} Check the VPN container's logs; Rebroid reconnects devices when the tunnel is back.`
          : `${detail} Waiting up to 30 seconds for it to recover.`,
        problem: null,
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

/** Why a running adapter is unhealthy, from its status file; undefined when it does not say. */
export const unhealthyAdapterReason = (
  adapter: DockerEgressAdapterHealth,
  now: number,
) => {
  const { status } = adapter;
  if (!status) return undefined;
  if (status.route === 'none')
    return 'The VPN container has no default route, so its tunnel is down or still connecting.';
  if (status.route === 'docker')
    return "The VPN container's default route goes to its Docker network instead of the tunnel, so its tunnel is down or still connecting.";
  if (!status.rules)
    return 'The egress adapter could not install its forwarding rules in the VPN container.';
  if (!status.forwarding)
    return 'IP forwarding is off in the VPN container, so it cannot forward device traffic.';
  if (!status.replyRoute)
    return 'The egress adapter could not add the route that sends replies back to devices.';
  const checkedAt = Date.parse(status.checkedAt);
  if (!Number.isFinite(checkedAt) || now - checkedAt > STALE_STATUS_MS)
    return 'The egress adapter stopped checking its rules.';
  return undefined;
};
