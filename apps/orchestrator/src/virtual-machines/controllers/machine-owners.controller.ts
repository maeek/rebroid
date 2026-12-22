import {
  Body,
  Controller,
  HttpCode,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ClearMachineOwners,
  clearMachineOwnersSchema,
} from '@rebroid/core/virtual-machines/metadata';
import { ClearedMachineOwnersDto } from '../dto/machine-metadata.dto';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * For the web service only. Not behind the feature flag: deleting a user must
 * clear their machines' owner even while virtual machines are turned off.
 */
@ApiTags('virtual-machines')
@Controller('virtual-machines/owners')
@UseInterceptors(LibvirtErrorInterceptor)
export class MachineOwnersController {
  constructor(private readonly metadata: MachineMetadataService) {}

  @Post('clear')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Remove the supplied deleted accounts as owner of their virtual machines. Tags and notes stay.',
  })
  @ApiOkResponse({ type: ClearedMachineOwnersDto })
  async clear(
    @Body({ schema: clearMachineOwnersSchema }) dto: ClearMachineOwners,
  ): Promise<ClearedMachineOwnersDto> {
    return { cleared: await this.metadata.clearOwners(dto.ownerUserIds) };
  }
}
