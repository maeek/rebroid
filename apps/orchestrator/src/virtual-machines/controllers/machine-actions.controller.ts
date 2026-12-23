import {
  Body,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam } from '@nestjs/swagger';
import {
  type MachineActionResponse,
  machineActionResponseSchema,
  type SetMachineAutostart,
  setMachineAutostartSchema,
} from '@rebroid/core/virtual-machines/machines';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineSummaryDto } from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import {
  type MachineActionResult,
  type MachinePowerAction,
  machinePowerActions,
  userContext,
} from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

const isPowerAction = (value: string): value is MachinePowerAction =>
  (machinePowerActions as readonly string[]).includes(value);

/** Power actions and autostart of machines, for the caller the BFF names in its headers. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/machines/:uuid')
export class MachineActionsController {
  constructor(
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
  ) {}

  @Post('actions/:action')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Starts, shuts down, forces off, reboots, resets, pauses or resumes a machine, and returns it read again. A shutdown returns once libvirt accepts the request. Not found when the machine is outside the caller’s scope; 409 when the state does not allow the action, a restore is running or a start would pass the open-machine limit.',
  })
  @ApiParam({ name: 'action', enum: machinePowerActions })
  @ApiOpenMachineQuota()
  @ApiOkResponse({ standardSchema: machineActionResponseSchema })
  async act(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @MachineRefParam() ref: MachineRef,
    @Param('action') action: string,
  ): Promise<MachineActionResponse> {
    if (!isPowerAction(action)) throw new NotFoundException();
    return this.respond(
      await this.lifecycle.perform(
        userContext(caller, maxOpenMachines),
        ref,
        action,
      ),
    );
  }

  @Put('autostart')
  @ApiOperation({
    summary:
      'Turns a machine’s autostart on or off and returns the machine read again. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: machineActionResponseSchema })
  async autostart(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: setMachineAutostartSchema }) dto: SetMachineAutostart,
  ): Promise<MachineActionResponse> {
    return this.respond(
      await this.lifecycle.setAutostart(userContext(caller), ref, dto.enabled),
    );
  }

  private respond({
    host,
    machine,
  }: MachineActionResult): MachineActionResponse {
    return {
      host: hostReadStatusDto(host),
      machine: machineSummaryDto(
        machine,
        this.model.annotationOf({ hostId: machine.hostId, uuid: machine.uuid }),
      ),
    };
  }
}
