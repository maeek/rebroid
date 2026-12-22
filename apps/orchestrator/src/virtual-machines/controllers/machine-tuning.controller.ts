import { Body, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import {
  type UpdateMachineTuning,
  updateMachineTuningSchema,
} from '@rebroid/core/virtual-machines/tuning';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import {
  MachineTuningDto,
  MachineTuningUpdateResponseDto,
  machineTuningChangeOf,
  machineTuningDto,
  machineTuningUpdateDto,
} from '../dto/machine-tuning.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { MachineTuningService } from '../tuning/machine-tuning.service';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** A machine's live and stored tuning. Administrators only: other callers get not found. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/tuning',
)
export class MachineTuningController {
  constructor(private readonly tuning: MachineTuningService) {}

  @Get()
  @ApiOperation({
    summary:
      'Everything that can be tuned on the machine, as it runs (`live`) and as it starts next (`config`), with the host’s CPUs and NUMA cells. Administrators only.',
  })
  @ApiOkResponse({ type: MachineTuningDto })
  async read(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineTuningDto> {
    return machineTuningDto(await this.tuning.read(caller, ref));
  }

  @Patch()
  @ApiOperation({
    summary:
      'Applies tuning changes in one scope, one libvirt call at a time. 422 `definition_invalid` names a refused part in `errors[0].field`; the parts before it stay applied (`applied`). A scope with `live` needs a running machine. Administrators only.',
  })
  @ApiOkResponse({ type: MachineTuningUpdateResponseDto })
  async update(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: updateMachineTuningSchema }) dto: UpdateMachineTuning,
  ): Promise<MachineTuningUpdateResponseDto> {
    return machineTuningUpdateDto(
      await this.tuning.update(
        userContext(caller),
        ref,
        machineTuningChangeOf(dto),
      ),
    );
  }
}
