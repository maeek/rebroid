import type { HostId } from './libvirt-host';

/** Injection token for the inventory events port. The adapter binds it with `useExisting`. */
export const LIBVIRT_INVENTORY_EVENTS = Symbol('LIBVIRT_INVENTORY_EVENTS');

/**
 * One thing that changed on a host. `config` means "the object changed in a
 * way that is not a power or definition transition: read it again".
 * `resynced` says the host's event connection is subscribed again, so the
 * consumer must rebuild its snapshot of that host; `disconnected` says events
 * stopped flowing and the snapshot is stale until the next `resynced`.
 */
export type InventoryChange =
  | {
      hostId: HostId;
      kind: 'machine' | 'network' | 'storage-pool';
      uuid: string;
      change:
        | 'defined'
        | 'undefined'
        | 'started'
        | 'stopped'
        | 'paused'
        | 'resumed'
        | 'config';
    }
  | { hostId: HostId; kind: 'resynced' | 'disconnected' };

/**
 * Changes of every host's inventory, from libvirt events. Changes of one host
 * keep libvirt's order; there is no order between hosts.
 */
export interface LibvirtInventoryEventsPort {
  /**
   * Notifies on every change of any host. A listener that throws is logged and
   * skipped. Returns a function that stops it.
   */
  subscribe(listener: (change: InventoryChange) => void): () => void;
}
