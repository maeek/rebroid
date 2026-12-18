import { Inject, Injectable } from '@nestjs/common';
import type { NetworkRef } from '../../libvirt/contracts/libvirt-network';
import {
  LIBVIRT_NETWORK_LIFECYCLE,
  type LibvirtNetworkLifecyclePort,
} from '../../libvirt/contracts/libvirt-network-lifecycle.port';
import type { NetworkSummary } from '../../libvirt/contracts/libvirt-network';
import type { HostReadStatus } from '../inventory/inventory-read-types';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';

export const networkPowerActions = ['start', 'stop'] as const;
export type NetworkPowerAction = (typeof networkPowerActions)[number];

export interface NetworkActionResult {
  host: HostReadStatus;
  network: NetworkSummary;
}

/**
 * Starts and stops networks and sets their autostart. Networks are host-level
 * objects, so every call is for the `all` scope only (the read model refuses
 * other callers before anything reaches libvirt). After the libvirt call the
 * host's networks are read again and the result is the fresh network.
 */
@Injectable()
export class NetworkActionsService {
  constructor(
    @Inject(LIBVIRT_NETWORK_LIFECYCLE)
    private readonly lifecycle: LibvirtNetworkLifecyclePort,
    private readonly model: InventoryReadModel,
  ) {}

  async perform(
    caller: Caller,
    ref: NetworkRef,
    action: NetworkPowerAction,
  ): Promise<NetworkActionResult> {
    return this.run(caller, ref, () =>
      action === 'start' ? this.lifecycle.start(ref) : this.lifecycle.stop(ref),
    );
  }

  setAutostart(
    caller: Caller,
    ref: NetworkRef,
    enabled: boolean,
  ): Promise<NetworkActionResult> {
    return this.run(caller, ref, () =>
      this.lifecycle.setAutostart(ref, enabled),
    );
  }

  private async run(
    caller: Caller,
    ref: NetworkRef,
    work: () => Promise<void>,
  ): Promise<NetworkActionResult> {
    this.model.assertAll(caller);
    await work();
    return this.model.readNetworkFresh(caller, ref);
  }
}
