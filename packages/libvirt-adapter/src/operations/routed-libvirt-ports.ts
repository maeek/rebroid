import type { HostId } from '../contracts/libvirt-host';
import type { LibvirtPorts } from '../libvirt-host';
import { buildPorts, hostIdOf, portMethodOf } from './port-methods';

/**
 * Ports whose every call goes to the ports `resolve` returns for the call's
 * host. An error of `resolve` rejects the call.
 */
export const routedLibvirtPorts = (
  resolve: (hostId: HostId) => LibvirtPorts,
): LibvirtPorts =>
  buildPorts(
    (port, method) =>
      async (...parameters) =>
        portMethodOf(
          resolve(hostIdOf(parameters[0])),
          port,
          method,
        )(...parameters),
  );
