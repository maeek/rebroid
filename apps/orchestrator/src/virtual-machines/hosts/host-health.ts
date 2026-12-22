import type {
  HostConsoleStatus,
  HostSummary,
} from '@rebroid/libvirt-adapter/contracts';
import type { HealthContributionEntries } from '../../health/contracts/health-contribution';
import type { ServiceHealthDto } from '../../health/dto/health-response.dto';

const ready = (
  host: HostSummary,
): Pick<ServiceHealthDto, 'ok' | 'status' | 'message'> => {
  const { state } = host;
  switch (state.state) {
    case 'connected':
      return {
        ok: true,
        status: 'healthy',
        message: state.info.kvm ? 'Connected' : 'Connected without KVM',
      };
    case 'disabled':
      return { ok: true, status: 'disabled', message: 'Disabled' };
    case 'not-enrolled':
      return {
        ok: false,
        status: 'unhealthy',
        message: 'No agent is enrolled for this host.',
      };
    case 'connecting':
      return { ok: false, status: 'unhealthy', message: 'Connecting' };
    case 'unreachable':
      return {
        ok: false,
        status: 'offline',
        message: state.reason?.message ?? 'The host is unreachable.',
      };
    case 'unsupported':
      return {
        ok: false,
        status: 'unhealthy',
        message: state.reason?.message ?? 'The host is not supported.',
      };
    case 'host-key-changed':
      return {
        ok: false,
        status: 'unhealthy',
        message: state.reason?.message ?? "The host's key changed.",
      };
  }
};

/**
 * One health entry for a host. The status follows the state (connected is
 * healthy, unreachable is offline, the others that need an admin are
 * unhealthy, disabled is disabled); `details` carries the real state, its
 * safe reason and what was read from the host. The console transport status
 * joins the details; it never changes the status.
 */
export const hostHealth = (
  host: HostSummary,
  console: HostConsoleStatus,
): ServiceHealthDto => {
  const { state } = host;
  return {
    ...ready(host),
    details: {
      hostId: host.id,
      name: host.name,
      kind: host.kind,
      state: state.state,
      ...(state.state !== 'disabled' && { since: state.since.toISOString() }),
      ...(state.state !== 'disabled' &&
        state.state !== 'connected' &&
        state.reason && { reason: state.reason }),
      ...(state.state === 'connected' && { info: state.info }),
      console: {
        lastFailure: console.lastFailure && {
          reason: console.lastFailure.reason,
          at: console.lastFailure.at.toISOString(),
        },
        sshSession: console.sshSession,
      },
    },
  };
};

/** The contribution's entries: one per host, keyed by host id. */
export const hostHealthEntries = (
  hosts: readonly HostSummary[],
  consoleOf: (hostId: string) => HostConsoleStatus,
): HealthContributionEntries =>
  Object.fromEntries(
    hosts.map((host) => [host.id, hostHealth(host, consoleOf(host.id))]),
  );
