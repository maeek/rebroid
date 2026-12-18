import type { NetworkDefinition, NetworkRef } from './libvirt-network';
import type { HostId } from './libvirt-host';

/** Injection token for the network lifecycle port. The adapter binds it with `useExisting`. */
export const LIBVIRT_NETWORK_LIFECYCLE = Symbol('LIBVIRT_NETWORK_LIFECYCLE');

/**
 * Changes a network's state. Every method fails with a `LibvirtAdapterError`:
 * `NotFound` for an unknown host or network, `InvalidState` when the network
 * is already in the requested state, and `HostUnavailable`, `ConnectionLost`
 * or `Timeout` when the host cannot be reached. After a `Timeout` or
 * `ConnectionLost` the action may still have happened: read the network again.
 *
 * Each call has the lifecycle deadline (30 s, queue time included).
 */
export interface LibvirtNetworkLifecyclePort {
  /** Starts an inactive network. */
  start(ref: NetworkRef, signal?: AbortSignal): Promise<void>;
  /** Stops an active network; machines attached to it lose their connection. */
  stop(ref: NetworkRef, signal?: AbortSignal): Promise<void>;
  /** Sets whether libvirt starts the network with its host. Does not need the network to be active. */
  setAutostart(
    ref: NetworkRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<void>;
  /**
   * Defines a persistent, inactive network from the definition and returns its
   * UUID. The caller checks that the name is free: libvirt would redefine an
   * existing network of the same name. A definition libvirt refuses (a bridge
   * name or range already in use) is `Failed`.
   */
  define(
    hostId: HostId,
    definition: NetworkDefinition,
    signal?: AbortSignal,
  ): Promise<string>;
  /** Undefines an inactive network. `InvalidState` while it is active. */
  remove(ref: NetworkRef, signal?: AbortSignal): Promise<void>;
}
