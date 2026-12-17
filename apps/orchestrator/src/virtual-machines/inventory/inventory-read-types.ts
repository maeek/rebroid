import type { HostId, HostKind } from '../../libvirt/contracts/libvirt-host';
import type { MachineSummary } from '../../libvirt/contracts/libvirt-machine';

/**
 * What every read says about a host's inventory: whether there is one
 * (`available`, false before the first full build or after the host is
 * disabled), whether it may be out of date (`stale`: the host's connection is
 * down, or it is connected but not yet rebuilt), and when it was last known
 * to be current.
 */
export interface HostReadStatus {
  hostId: HostId;
  name: string;
  kind: HostKind;
  state:
    | 'disabled'
    | 'connecting'
    | 'connected'
    | 'unreachable'
    | 'unsupported'
    | 'host-key-changed';
  available: boolean;
  stale: boolean;
  refreshedAt: Date | null;
}

/** Changes of the read model that a stream forwards. Machines come unfiltered; the stream scopes them. */
export type InventoryReadEvent =
  | { kind: 'host'; host: HostReadStatus }
  | { kind: 'host-machines'; host: HostReadStatus; machines: MachineSummary[] }
  | { kind: 'machine'; machine: MachineSummary }
  | {
      kind: 'machine-removed';
      hostId: HostId;
      uuid: string;
      /**
       * Set when the host's inventory was dropped (the host was disabled or
       * removed) and not because the machine is gone. Streams still announce
       * it; claims and metadata must not treat the machine as gone.
       */
      hostDropped?: true;
    };
