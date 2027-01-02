import { hostColorOrder, machineColorOf } from '@rebroid/core/machines/colors';
import type { Host, HostEnrolment } from '@rebroid/core/virtual-machines/hosts';
import type { HostSummary } from '@rebroid/libvirt-adapter/contracts';
import type { HostEnrolment as IssuedEnrolment } from '../../libvirt/contracts/libvirt-hosts.port';

export const hostEnrolmentDto = ({
  command,
  compose,
  expiresAt,
}: IssuedEnrolment): HostEnrolment => ({
  command,
  compose,
  expiresAt: expiresAt.toISOString(),
});

/** The wire form of a host: dates as ISO strings. */
export const hostDto = (host: HostSummary): Host => {
  const { state, openEnrolment } = host;
  const wire: Host['state'] =
    state.state === 'disabled'
      ? { state: 'disabled' }
      : {
          state: state.state,
          since: state.since.toISOString(),
          ...(state.state === 'connected'
            ? { info: state.info }
            : state.reason && { reason: state.reason }),
        };
  return {
    id: host.id,
    name: host.name,
    // A key that a later release dropped still needs a colour.
    color: machineColorOf(host.color) ?? hostColorOrder[0],
    kind: host.kind,
    enabled: host.enabled,
    virtualMachines: host.virtualMachines ?? true,
    docker: host.docker ?? true,
    remoteDesktops: host.remoteDesktops ?? false,
    agent: host.agent && {
      version: host.agent.version,
      address: host.agent.address,
      duplicate: host.agent.duplicate && {
        at: host.agent.duplicate.at.toISOString(),
        address: host.agent.duplicate.address,
      },
      ...(host.agent.services && { services: [...host.agent.services] }),
      ...(host.agent.compatibility && {
        compatibility: {
          ...host.agent.compatibility,
          missing: [...host.agent.compatibility.missing],
        },
      }),
    },
    openEnrolment: openEnrolment && {
      refusal: openEnrolment.refusal && {
        ...openEnrolment.refusal,
        at: openEnrolment.refusal.at.toISOString(),
      },
    },
    ssh: host.ssh,
    state: wire,
  };
};
