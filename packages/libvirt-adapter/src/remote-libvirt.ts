import type { AgentAccess } from '@rebroid/agent-protocol';
import type { HostId } from './contracts/libvirt-host';
import type { LibvirtHost } from './libvirt-host';
import { RemoteLibvirtHost } from './remote/remote-libvirt-host';

/** A host's daemon behind its agent. */
export const createRemoteLibvirt = (options: {
  hostId: HostId;
  agents: AgentAccess;
}): LibvirtHost => new RemoteLibvirtHost(options.hostId, options.agents);
