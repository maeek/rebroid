import {
  Body,
  Controller,
  HttpCode,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import {
  type ClearedMachineOwners,
  type ClearMachineOwners,
  clearMachineOwnersSchema,
} from '@rebroid/core/virtual-machines/metadata';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * For the web service only. Not behind the feature flag: deleting a user must
 * clear their machines' owner even while virtual machines are turned off.
 */
@Controller('virtual-machines/owners')
@UseInterceptors(LibvirtErrorInterceptor)
export class MachineOwnersController {
  constructor(private readonly metadata: MachineMetadataService) {}

  /**
   * Remove the supplied deleted accounts as owner of their virtual machines.
   * Tags and notes stay.
   */
  @Post('clear')
  @HttpCode(200)
  async clear(
    @Body({ schema: clearMachineOwnersSchema }) dto: ClearMachineOwners,
  ): Promise<ClearedMachineOwners> {
    return { cleared: await this.metadata.clearOwners(dto.ownerUserIds) };
  }
}
