import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  MachineTuningDto,
  MachineTuningUpdateResponseDto,
  UpdateMachineTuningDto,
  machineTuningChangeOf,
  machineTuningDto,
  machineTuningUpdateDto,
} from '../dto/machine-tuning.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { MachineTuningService } from '../tuning/machine-tuning.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/** A machine's live and stored tuning. Administrators only: other callers get not found. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid/tuning')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineTuningDto> {
    return machineTuningDto(await this.tuning.read(caller, { hostId, uuid }));
  }

  @Patch()
  @ApiOperation({
    summary:
      'Applies tuning changes in one scope, one libvirt call at a time. 422 `definition_invalid` names a refused part in `errors[0].field`; the parts before it stay applied (`applied`). A scope with `live` needs a running machine. Administrators only.',
  })
  @ApiOkResponse({ type: MachineTuningUpdateResponseDto })
  async update(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: UpdateMachineTuningDto,
  ): Promise<MachineTuningUpdateResponseDto> {
    return machineTuningUpdateDto(
      await this.tuning.update(
        userContext(caller),
        { hostId, uuid },
        machineTuningChangeOf(dto),
      ),
    );
  }
}
