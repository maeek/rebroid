import {
  Body,
  Delete,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  type CreateDiskVolume,
  createDiskVolumeSchema,
  type SetStoragePoolAutostart,
  setStoragePoolAutostartSchema,
  type StoragePoolActionResponse,
} from '@rebroid/core/virtual-machines/storage';
import type { StoragePoolRef } from '@rebroid/libvirt-adapter/contracts';
import { GuestToolsService } from '../guest-tools/guest-tools.service';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import {
  type StoragePoolAction,
  type StoragePoolActionResult,
  StoragePoolLifecycleService,
  storagePoolActions,
} from '../lifecycle/storage-pool-lifecycle.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { StoragePoolRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

const isPoolAction = (value: string): value is StoragePoolAction =>
  (storagePoolActions as readonly string[]).includes(value);

/** Activation, autostart and removal of storage pools, and deletion of their volumes. Only for the `all` scope. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/storage-pools/:poolUuid',
)
export class StoragePoolActionsController {
  constructor(
    private readonly pools: StoragePoolLifecycleService,
    private readonly guestTools: GuestToolsService,
  ) {}

  /**
   * Activates or deactivates a storage pool and returns it read again.
   * Forbidden outside the `all` scope; 404 when the pool does not exist; 409
   * when the pool’s state does not allow the action.
   */
  @Post('actions/:action')
  @HttpCode(200)
  async act(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
    @Param('action') action: string,
  ): Promise<StoragePoolActionResponse> {
    if (!isPoolAction(action)) throw new NotFoundException();
    return respond(await this.pools.perform(caller, ref, action));
  }

  /**
   * Turns a storage pool’s autostart on or off and returns the pool read again.
   * Forbidden outside the `all` scope.
   */
  @Put('autostart')
  async autostart(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
    @Body({ schema: setStoragePoolAutostartSchema })
    dto: SetStoragePoolAutostart,
  ): Promise<StoragePoolActionResponse> {
    return respond(await this.pools.setAutostart(caller, ref, dto.enabled));
  }

  @Post('volumes')
  @HttpCode(204)
  async createVolume(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
    @Body({ schema: createDiskVolumeSchema }) dto: CreateDiskVolume,
  ): Promise<void> {
    await this.pools.createVolume(caller, ref, {
      name: dto.name,
      sizeBytes: dto.sizeGiB * 1024 ** 3,
    });
  }

  /**
   * Deletes a volume and its data from the host. Forbidden outside the `all`
   * scope; 404 when the volume does not exist; 409 while the pool is inactive.
   */
  @Delete('volumes/:volumeName')
  @HttpCode(204)
  async deleteVolume(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
    @Param('volumeName') volumeName: string,
  ): Promise<void> {
    await this.pools.deleteVolume(caller, ref, volumeName);
    await this.guestTools.forget(ref, volumeName);
  }

  /**
   * Removes an inactive storage pool’s definition; the data of its volumes
   * stays on the host. 409 while the pool is active.
   */
  @Delete()
  @HttpCode(204)
  async remove(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
  ): Promise<void> {
    await this.pools.remove(caller, ref);
  }
}

const respond = ({
  host,
  pool,
}: StoragePoolActionResult): StoragePoolActionResponse => ({
  host: hostReadStatusDto(host),
  pool,
});
