import {
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  MachineActionResponseDto,
  SetMachineAutostartDto,
} from '../dto/machine-action.dto';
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
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../scope/open-machine-quota.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

const isPowerAction = (value: string): value is MachinePowerAction =>
  (machinePowerActions as readonly string[]).includes(value);

/** Power actions and autostart of machines, for the caller the BFF names in its headers. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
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
  @ApiOkResponse({ type: MachineActionResponseDto })
  async act(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('action') action: string,
  ): Promise<MachineActionResponseDto> {
    if (!isPowerAction(action)) throw new NotFoundException();
    return this.respond(
      await this.lifecycle.perform(
        userContext(caller, maxOpenMachines),
        { hostId, uuid },
        action,
      ),
    );
  }

  @Put('autostart')
  @ApiOperation({
    summary:
      'Turns a machine’s autostart on or off and returns the machine read again. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ type: MachineActionResponseDto })
  async autostart(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: SetMachineAutostartDto,
  ): Promise<MachineActionResponseDto> {
    return this.respond(
      await this.lifecycle.setAutostart(
        userContext(caller),
        { hostId, uuid },
        dto.enabled,
      ),
    );
  }

  private respond({
    host,
    machine,
  }: MachineActionResult): MachineActionResponseDto {
    return {
      host: hostReadStatusDto(host),
      machine: machineSummaryDto(
        machine,
        this.model.annotationOf({ hostId: machine.hostId, uuid: machine.uuid }),
      ),
    };
  }
}
