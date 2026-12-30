import { Body, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import {
  type ApproveGuestTools,
  approveGuestToolsSchema,
  type DownloadGuestTools,
  downloadGuestToolsSchema,
  type GuestToolsChange,
  guestToolsChangeSchema,
  type GuestToolsDownload,
  guestToolsDownloadSchema,
  type InsertGuestTools,
  insertGuestToolsSchema,
  type MachineGuestTools,
  machineGuestToolsSchema,
} from '@rebroid/core/virtual-machines/guest-tools';
import type {
  MachineRef,
  StoragePoolRef,
} from '@rebroid/libvirt-adapter/contracts';
import { GuestToolsDownloadService } from '../guest-tools/guest-tools-download.service';
import { GuestToolsService } from '../guest-tools/guest-tools.service';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import {
  MachineRefParam,
  StoragePoolRefParam,
} from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Which discs of a pool are guest tools. Only for the `all` scope. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/storage-pools/:poolUuid',
)
export class PoolGuestToolsController {
  constructor(
    private readonly guestTools: GuestToolsService,
    private readonly downloads: GuestToolsDownloadService,
  ) {}

  @Put('volumes/:volumeName/guest-tools')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Approves an ISO image as guest tools, or takes that back: everyone who can see a machine of the host may insert an approved disc into it. Forbidden outside the `all` scope; 404 when the volume does not exist; 400 `guest_tools_not_a_disc` for another file.',
  })
  @ApiNoContentResponse()
  approve(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
    @Param('volumeName') volumeName: string,
    @Body({ schema: approveGuestToolsSchema }) dto: ApproveGuestTools,
  ): Promise<void> {
    return this.guestTools.setApproved(caller, ref, volumeName, dto.approved);
  }

  @Post('guest-tools/download')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Downloads an ISO image into the pool and approves it. It answers once the server behind the link has said what it sends; the download goes on as a job. Forbidden outside the `all` scope; 409 `volume_exists` when the pool has a volume of that name; 502 `guest_tools_link_unavailable` when the link does not answer.',
  })
  @ApiAcceptedResponse({ standardSchema: guestToolsDownloadSchema })
  download(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
    @Body({ schema: downloadGuestToolsSchema }) dto: DownloadGuestTools,
  ): Promise<GuestToolsDownload> {
    return this.downloads.start(caller, ref, dto);
  }
}

/** The guest tools of a machine, for everyone who can see it. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/guest-tools',
)
export class MachineGuestToolsController {
  constructor(private readonly guestTools: GuestToolsService) {}

  @Get()
  @ApiOperation({
    summary:
      'The discs that the caller may insert into the machine, and the one that is in. Not found outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: machineGuestToolsSchema })
  read(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineGuestTools> {
    return this.guestTools.read(caller, ref);
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Inserts an approved disc into the machine’s CD drive, also while it runs. Without a drive the machine gets one, a running machine at its next start. Not found outside the caller’s scope or without the approval; 409 `guest_tools_replaces_disc` when another disc would come out and `replace` is false; 409 `media_locked` while the guest uses the disc in the drive.',
  })
  @ApiOkResponse({ standardSchema: guestToolsChangeSchema })
  insert(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: insertGuestToolsSchema }) dto: InsertGuestTools,
  ): Promise<GuestToolsChange> {
    return this.guestTools.insert(userContext(caller), ref, dto);
  }

  @Delete()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Takes the approved disc out of the machine. Any other disc stays. Not found outside the caller’s scope; 409 `media_locked` while the guest uses it.',
  })
  @ApiOkResponse({ standardSchema: guestToolsChangeSchema })
  eject(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<GuestToolsChange> {
    return this.guestTools.eject(userContext(caller), ref);
  }
}
