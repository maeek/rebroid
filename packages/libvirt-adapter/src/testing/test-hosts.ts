import type { HostTransport } from '../connection/host-transport';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type { LibvirtHost, LibvirtPorts } from '../libvirt-host';
import { createLocalLibvirt } from '../local-libvirt';
import { routedLibvirtPorts } from '../operations/routed-libvirt-ports';
import { until } from './until';

/** Several real adapters, each on its own daemon, behind one set of ports. */
export interface TestHosts {
  ports: LibvirtPorts;
  /** Throws `NotFound` for an id that is no host's. */
  host(hostId: HostId): LibvirtHost;
  connected(hostId: HostId): Promise<void>;
  stop(): Promise<void>;
}

export const createTestHosts = (
  transports: ReadonlyMap<HostId, HostTransport>,
): TestHosts => {
  const hosts = new Map(
    [...transports].map(([hostId, transport]) => [
      hostId,
      createLocalLibvirt({
        hostId,
        socketDir: '/nonexistent',
        consoleSocketDirs: [],
        transport,
      }),
    ]),
  );
  const host = (hostId: HostId) => {
    const found = hosts.get(hostId);
    if (!found) throw new LibvirtAdapterError('NotFound');
    return found;
  };
  return {
    ports: routedLibvirtPorts((hostId) => host(hostId).ports),
    host,
    connected: async (hostId) => {
      await until(
        `host ${hostId} to connect`,
        () => host(hostId).state().state === 'connected',
      );
    },
    stop: async () => {
      await Promise.all([...hosts.values()].map((each) => each.stop()));
    },
  };
};

/** Starts a host for every transport and waits until all are connected. */
export const startTestHosts = async (
  transports: ReadonlyMap<HostId, HostTransport>,
): Promise<TestHosts> => {
  const hosts = createTestHosts(transports);
  for (const hostId of transports.keys()) hosts.host(hostId).start();
  for (const hostId of transports.keys()) await hosts.connected(hostId);
  return hosts;
};
