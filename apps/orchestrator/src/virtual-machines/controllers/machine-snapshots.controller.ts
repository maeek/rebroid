import {
  Body,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { libvirtNamePattern } from '@rebroid/core/virtual-machines/limits';
import {
  type CreateMachineSnapshot,
  createMachineSnapshotSchema,
  type MachineActionResponse,
  machineActionResponseSchema,
  type MachineSnapshot,
  machineSnapshotListSchema,
  machineSnapshotSchema,
} from '@rebroid/core/virtual-machines/machines';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineSummaryDto } from '../dto/machine.dto';
import { machineSnapshotDto } from '../dto/machine-snapshot.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { MachineSnapshotsService } from '../snapshots/machine-snapshots.service';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** A name in the path that no snapshot can have is not found. */
const snapshotName = (name: string) => {
  if (!libvirtNamePattern.test(name)) throw new NotFoundException();
  return name;
};

/** A machine's snapshots: listed and changed by callers who see the machine. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/snapshots',
)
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
  @ApiOkResponse({ standardSchema: machineSnapshotListSchema })
  async list(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineSnapshot[]> {
    const snapshots = await this.snapshots.list(caller, ref);
    return snapshots.map(machineSnapshotDto);
  }

  @Post()
  @ApiOperation({
    summary:
      'Takes a snapshot of the machine’s disks, and of its memory while it runs. Not found when the machine is outside the caller’s scope. 409 `snapshot_exists` for a name the machine already uses, or while a restore runs; 422 `unsupported` when the host cannot snapshot the machine’s disks or firmware.',
  })
  @ApiCreatedResponse({ standardSchema: machineSnapshotSchema })
  async create(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: createMachineSnapshotSchema }) dto: CreateMachineSnapshot,
  ): Promise<MachineSnapshot> {
    return machineSnapshotDto(
      await this.snapshots.create(userContext(caller), ref, {
        name: dto.name,
        description: dto.description || undefined,
      }),
    );
  }

  @Post(':name/revert')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Returns the machine to the snapshot: its disks, and its memory and power state when the snapshot has them. What happened since is lost. A revert that brings a stopped machine back running counts against the open-machine limit. The machine’s hardware settings come back too: for an owner-scoped caller, 403 `snapshot_reserved_hardware` when that changes one that only administrators set. Returns the machine read again.',
  })
  @ApiOpenMachineQuota()
  @ApiOkResponse({ standardSchema: machineActionResponseSchema })
  async revert(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @MachineRefParam() ref: MachineRef,
    @Param('name') name: string,
  ): Promise<MachineActionResponse> {
    const { host, machine } = await this.snapshots.revert(
      userContext(caller, maxOpenMachines),
      ref,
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
    @MachineRefParam() ref: MachineRef,
    @Param('name') name: string,
  ): Promise<void> {
    await this.snapshots.delete(userContext(caller), ref, snapshotName(name));
  }
}
