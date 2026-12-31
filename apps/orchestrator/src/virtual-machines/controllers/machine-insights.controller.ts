import { Get } from '@nestjs/common';
import {
  type MachineCompatibility,
  type MachineGuestInfo,
  type MachineHealth,
  type MachinePendingChanges,
} from '@rebroid/core/virtual-machines/stats';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { machinePendingChangesDto } from '../dto/machine-insights.dto';
import { MachineInsightsService } from '../insights/machine-insights.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Read-only views of one machine. None of them changes it. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/machines/:uuid')
export class MachineInsightsController {
  constructor(private readonly insights: MachineInsightsService) {}

  /**
   * What a running machine gets at its next start: the differences between the
   * configuration it runs with and its stored definition. Empty for a machine
   * that is off. Owners see only the devices and resources their hardware
   * editor shows.
   */
  @Get('definition/pending')
  async pending(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachinePendingChanges> {
    return machinePendingChangesDto(
      await this.insights.pendingChanges(caller, ref),
    );
  }

  /**
   * What the host’s hypervisor supports for the machine’s emulator,
   * architecture and machine type, with the machine’s settings checked against
   * it. `unknown` where the host does not report a value. Owners do not see the
   * emulator path.
   */
  @Get('definition/compatibility')
  compatibility(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineCompatibility> {
    return this.insights.compatibility(caller, ref);
  }

  /**
   * Disk capacity and I/O errors, guest memory figures, hypervisor messages and
   * the number of pending changes. Values the host or guest does not report are
   * null.
   */
  @Get('health')
  health(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineHealth> {
    return this.insights.health(caller, ref);
  }

  /**
   * What the guest agent reports (hostname, operating system, filesystems) and
   * the guest’s addresses by source: the agent, DHCP leases and the host’s
   * neighbor table. Asks the guest, so it is slower than other reads.
   */
  @Get('guest')
  guest(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineGuestInfo> {
    return this.insights.guest(caller, ref);
  }
}
