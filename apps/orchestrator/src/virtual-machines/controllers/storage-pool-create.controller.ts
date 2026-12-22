import { Body, HttpCode, Param, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation } from '@nestjs/swagger';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { storagePoolDto } from '../dto/host-inventory.dto';
import {
  CreateStoragePoolDto,
  StoragePoolActionResponseDto,
} from '../dto/storage-pool-action.dto';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Creation of storage pools. Only for the `all` scope. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/storage-pools')
export class StoragePoolCreateController {
  constructor(private readonly pools: StoragePoolLifecycleService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Defines a directory storage pool on the host, builds its directory, and applies autostart and start as asked. Forbidden outside the `all` scope; 409 when the host already has a pool with the name.',
  })
  @ApiCreatedResponse({ type: StoragePoolActionResponseDto })
  async create(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Body() dto: CreateStoragePoolDto,
  ): Promise<StoragePoolActionResponseDto> {
    const { host, pool } = await this.pools.create(caller, hostId, {
      name: dto.name,
      type: dto.type,
      path: dto.path,
      autostart: dto.autostart,
      start: dto.start,
    });
    return { host: hostReadStatusDto(host), pool: storagePoolDto(pool) };
  }
}
