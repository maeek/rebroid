import type { HostId, HostState, HostSummary } from './libvirt-host';

/** Injection token for the hosts port. The adapter binds it with `useExisting`. */
export const LIBVIRT_HOSTS = Symbol('LIBVIRT_HOSTS');

/**
 * What the domain and platform contributions know about libvirt hosts. This
 * is the read side; the admin operations on remote hosts (create, update,
 * accept host key, remove) are added with them.
 */
export interface LibvirtHostsPort {
  /** Every host with its current state, from memory. Never touches a host. */
  list(): HostSummary[];
  /**
   * Notifies on every state change of any host, including a host turning
   * `disabled` when the feature is turned off. Returns a function that stops it.
   */
  subscribe(listener: (hostId: HostId, state: HostState) => void): () => void;
}
