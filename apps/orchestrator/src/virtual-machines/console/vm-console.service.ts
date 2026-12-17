import { Inject, Injectable } from '@nestjs/common';
import {
  LIBVIRT_CONSOLE,
  type ConsoleSetupResult,
  type LibvirtConsolePort,
  type MachineConsoleInfo,
} from '../../libvirt/contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';

/**
 * The console of a machine as the domain sees it: what it can do, and the
 * one change Rebroid makes to a machine's definition for it.
 */
@Injectable()
export class VmConsoleService {
  constructor(
    @Inject(LIBVIRT_CONSOLE) private readonly console: LibvirtConsolePort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
  ) {}

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async info(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineConsoleInfo> {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    return this.console.getConsoleInfo(ref, signal);
  }

  /**
   * Sets the machine's definition up for the console. It is a machine change:
   * admitted as `vm_change` (refused during a restore), queued behind the
   * machine's other changes and recorded in the activity log as
   * "Console set up". A running machine is never restarted.
   */
  setUp(
    context: MachineActionContext,
    ref: MachineRef,
  ): Promise<ConsoleSetupResult> {
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'console-setup' },
      (machine, signal) => this.console.setUpConsole(machine, signal),
      ({ appliesAt }) => ({ appliesAt }),
    );
  }
}
