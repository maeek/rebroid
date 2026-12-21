import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { MachineActionResponseDto } from '../dto/machine-action.dto';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineSummaryDto } from '../dto/machine.dto';
import {
  CreateMachineSnapshotDto,
  MachineSnapshotDto,
  machineSnapshotDto,
  snapshotNamePattern,
} from '../dto/machine-snapshot.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../scope/open-machine-quota.decorator';
import { MachineSnapshotsService } from '../snapshots/machine-snapshots.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/** A name in the path that no snapshot can have is not found. */
const snapshotName = (name: string) => {
  if (!snapshotNamePattern.test(name)) throw new NotFoundException();
  return name;
};

/** A machine's snapshots: listed and changed by callers who see the machine. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid/snapshots')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class MachineSnapshotsController {
  constructor(
    private readonly snapshots: MachineSnapshotsService,
    private readonly model: InventoryReadModel,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'The machine’s snapshots, newest first. Never includes disk paths or console passwords. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ type: [MachineSnapshotDto] })
  async list(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineSnapshotDto[]> {
    const snapshots = await this.snapshots.list(caller, { hostId, uuid });
    return snapshots.map(machineSnapshotDto);
  }

  @Post()
  @ApiOperation({
    summary:
      'Takes a snapshot of the machine’s disks, and of its memory while it runs. Not found when the machine is outside the caller’s scope. 409 `snapshot_exists` for a name the machine already uses, or while a restore runs; 422 `unsupported` when the host cannot snapshot the machine’s disks or firmware.',
  })
  @ApiOkResponse({ type: MachineSnapshotDto })
  async create(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: CreateMachineSnapshotDto,
  ): Promise<MachineSnapshotDto> {
    return machineSnapshotDto(
      await this.snapshots.create(
        userContext(caller),
        { hostId, uuid },
        { name: dto.name, description: dto.description?.trim() || undefined },
      ),
    );
  }

  @Post(':name/revert')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Returns the machine to the snapshot: its disks, and its memory and power state when the snapshot has them. What happened since is lost. A revert that brings a stopped machine back running counts against the open-machine limit. Returns the machine read again.',
  })
  @ApiOpenMachineQuota()
  @ApiOkResponse({ type: MachineActionResponseDto })
  async revert(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('name') name: string,
  ): Promise<MachineActionResponseDto> {
    const { host, machine } = await this.snapshots.revert(
      userContext(caller, maxOpenMachines),
      { hostId, uuid },
      snapshotName(name),
    );
    return {
      host: hostReadStatusDto(host),
      machine: machineSummaryDto(
        machine,
        this.model.annotationOf({ hostId: machine.hostId, uuid: machine.uuid }),
      ),
    };
  }

  @Delete(':name')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes one snapshot. Snapshots taken after it are kept. Not found when the machine is outside the caller’s scope.',
  })
  @ApiNoContentResponse()
  async delete(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('name') name: string,
  ): Promise<void> {
    await this.snapshots.delete(
      userContext(caller),
      { hostId, uuid },
      snapshotName(name),
    );
  }
}
