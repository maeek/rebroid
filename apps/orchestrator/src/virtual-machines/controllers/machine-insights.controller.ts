import { Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import {
  MachineCompatibilityDto,
  MachineGuestInfoDto,
  MachineHealthDto,
  MachinePendingChangesDto,
  machineCompatibilityDto,
  machineGuestInfoDto,
  machineHealthDto,
  machinePendingChangesDto,
} from '../dto/machine-insights.dto';
import { MachineInsightsService } from '../insights/machine-insights.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Read-only views of one machine. None of them changes it. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/machines/:uuid')
export class MachineInsightsController {
  constructor(private readonly insights: MachineInsightsService) {}

  @Get('definition/pending')
  @ApiOperation({
    summary:
      'What a running machine gets at its next start: the differences between the configuration it runs with and its stored definition. Empty for a machine that is off. Owners see only the devices and resources their hardware editor shows.',
  })
  @ApiOkResponse({ type: MachinePendingChangesDto })
  async pending(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachinePendingChangesDto> {
    return machinePendingChangesDto(
      await this.insights.pendingChanges(caller, ref),
    );
  }

  @Get('definition/compatibility')
  @ApiOperation({
    summary:
      'What the host’s hypervisor supports for the machine’s emulator, architecture and machine type, with the machine’s settings checked against it. `unknown` where the host does not report a value. Owners do not see the emulator path.',
  })
  @ApiOkResponse({ type: MachineCompatibilityDto })
  async compatibility(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineCompatibilityDto> {
    return machineCompatibilityDto(
      await this.insights.compatibility(caller, ref),
    );
  }

  @Get('health')
  @ApiOperation({
    summary:
      'Disk capacity and I/O errors, guest memory figures, hypervisor messages and the number of pending changes. Values the host or guest does not report are null.',
  })
  @ApiOkResponse({ type: MachineHealthDto })
  async health(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineHealthDto> {
    return machineHealthDto(await this.insights.health(caller, ref));
  }

  @Get('guest')
  @ApiOperation({
    summary:
      'What the guest agent reports (hostname, operating system, filesystems) and the guest’s addresses by source: the agent, DHCP leases and the host’s neighbor table. Asks the guest, so it is slower than other reads.',
  })
  @ApiOkResponse({ type: MachineGuestInfoDto })
  async guest(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineGuestInfoDto> {
    return machineGuestInfoDto(await this.insights.guest(caller, ref));
  }
}
