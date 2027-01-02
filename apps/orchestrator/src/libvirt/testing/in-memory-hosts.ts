import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import type { InMemoryLibvirt } from '@rebroid/libvirt-adapter/testing';
import type { LibvirtHostsPort } from '../contracts/libvirt-hosts.port';

const unsupported = () =>
  Promise.reject(new LibvirtAdapterError('Unsupported'));

/** The `LIBVIRT_HOSTS` view of the fake. */
export const inMemoryHostsPort = (fake: InMemoryLibvirt): LibvirtHostsPort => ({
  list: () => fake.list(),
  listShown: () => fake.list(),
  isLoaded: () => true,
  subscribe: (listener) => fake.subscribeStates(listener),
  consoleStatus: (hostId) => fake.consoleStatus(hostId),
  // The fake's hosts are given, so nothing enrols or connects here.
  agentCommand: () => {
    throw new LibvirtAdapterError('Unsupported');
  },
  createAgentHost: unsupported,
  createSshHost: unsupported,
  enrol: unsupported,
  acceptHostKey: unsupported,
  reconnect: unsupported,
  getPublicKey: unsupported,
  rekey: unsupported,
  update: async (hostId, input) => fake.updateHost(hostId, input),
  remove: async (hostId) => fake.deleteHost(hostId),
});
