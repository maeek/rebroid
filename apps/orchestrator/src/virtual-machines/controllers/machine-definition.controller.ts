import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { MachineDefinitionService } from '../definition/machine-definition.service';
import {
  MachineDefinitionDto,
  machineDefinitionChange,
  machineDefinitionDto,
  MachineDefinitionUpdateResponseDto,
  machineDefinitionUpdateDto,
  UpdateMachineDefinitionDto,
} from '../dto/machine-definition.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** A machine's stored definition: resources and devices, read and edited as one revision. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid/definition')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class MachineDefinitionController {
  constructor(private readonly definitions: MachineDefinitionService) {}

  @Get()
  @ApiOperation({
    summary:
      'A machine’s stored definition for the hardware editor: CPU and memory, and its disks, network interfaces and graphics with typed fields and their XML. Never includes console passwords. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ type: MachineDefinitionDto })
  async get(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineDefinitionDto> {
    return machineDefinitionDto(
      await this.definitions.read(caller, { hostId, uuid }),
    );
  }

  @Patch()
  @ApiOperation({
    summary:
      'Changes CPU, memory and devices in one redefinition of the stored definition, or changes nothing. A running machine is never restarted and gets the change at its next start. An owner-scoped caller may change resources and device settings of a machine they own, not what a device connects to (file, pool volume, network, bridge, listen address) nor raw XML: those parts come back as 422 `rejected`; not found outside the caller’s scope; 409 `definition_conflict` when `expectedRevision` is stale or a restore is running; 422 `definition_invalid` with `errors` (`deviceId`, `field`, `code`) for the refused parts, or `unsupported` for a transient machine.',
  })
  @ApiOkResponse({ type: MachineDefinitionUpdateResponseDto })
  async patch(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: UpdateMachineDefinitionDto,
  ): Promise<MachineDefinitionUpdateResponseDto> {
    return machineDefinitionUpdateDto(
      await this.definitions.edit(
        userContext(caller),
        { hostId, uuid },
        machineDefinitionChange(dto),
      ),
    );
  }
}
