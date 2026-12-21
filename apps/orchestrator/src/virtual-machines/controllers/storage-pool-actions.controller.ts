import {
  Body,
  Controller,
  Delete,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { storagePoolDto } from '../dto/host-inventory.dto';
import {
  CreateDiskVolumeDto,
  SetStoragePoolAutostartDto,
  StoragePoolActionResponseDto,
} from '../dto/storage-pool-action.dto';
import {
  type StoragePoolAction,
  type StoragePoolActionResult,
  StoragePoolLifecycleService,
  storagePoolActions,
} from '../lifecycle/storage-pool-lifecycle.service';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

const isPoolAction = (value: string): value is StoragePoolAction =>
  (storagePoolActions as readonly string[]).includes(value);

/** Activation, autostart and removal of storage pools, and deletion of their volumes. Only for the `all` scope. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/storage-pools/:poolUuid')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class StoragePoolActionsController {
  constructor(private readonly pools: StoragePoolLifecycleService) {}

  @Post('actions/:action')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Activates or deactivates a storage pool and returns it read again. Forbidden outside the `all` scope; 404 when the pool does not exist; 409 when the pool’s state does not allow the action.',
  })
  @ApiParam({ name: 'action', enum: storagePoolActions })
  @ApiOkResponse({ type: StoragePoolActionResponseDto })
  async act(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('poolUuid') poolUuid: string,
    @Param('action') action: string,
  ): Promise<StoragePoolActionResponseDto> {
    if (!isPoolAction(action)) throw new NotFoundException();
    return respond(
      await this.pools.perform(caller, { hostId, uuid: poolUuid }, action),
    );
  }

  @Put('autostart')
  @ApiOperation({
    summary:
      'Turns a storage pool’s autostart on or off and returns the pool read again. Forbidden outside the `all` scope.',
  })
  @ApiOkResponse({ type: StoragePoolActionResponseDto })
  async autostart(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('poolUuid') poolUuid: string,
    @Body() dto: SetStoragePoolAutostartDto,
  ): Promise<StoragePoolActionResponseDto> {
    return respond(
      await this.pools.setAutostart(
        caller,
        { hostId, uuid: poolUuid },
        dto.enabled,
      ),
    );
  }

  @Post('volumes')
  @HttpCode(204)
  @ApiNoContentResponse()
  async createVolume(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('poolUuid') poolUuid: string,
    @Body() dto: CreateDiskVolumeDto,
  ): Promise<void> {
    await this.pools.createVolume(
      caller,
      { hostId, uuid: poolUuid },
      { name: dto.name, sizeBytes: dto.sizeGiB * 1024 ** 3 },
    );
  }

  @Delete('volumes/:volumeName')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes a volume and its data from the host. Forbidden outside the `all` scope; 404 when the volume does not exist; 409 while the pool is inactive.',
  })
  @ApiNoContentResponse()
  async deleteVolume(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('poolUuid') poolUuid: string,
    @Param('volumeName') volumeName: string,
  ): Promise<void> {
    await this.pools.deleteVolume(
      caller,
      { hostId, uuid: poolUuid },
      volumeName,
    );
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Removes an inactive storage pool’s definition; the data of its volumes stays on the host. 409 while the pool is active.',
  })
  @ApiNoContentResponse()
  async remove(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('poolUuid') poolUuid: string,
  ): Promise<void> {
    await this.pools.remove(caller, { hostId, uuid: poolUuid });
  }
}

const respond = ({
  host,
  pool,
}: StoragePoolActionResult): StoragePoolActionResponseDto => ({
  host: hostReadStatusDto(host),
  pool: storagePoolDto(pool),
});
