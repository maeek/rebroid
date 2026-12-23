import {
  BadRequestException,
  Body,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseBoolPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import {
  type BeginBackup,
  beginBackupSchema,
  type BlockJobResponse,
  blockJobResponseSchema,
  type BlockJobSpeed,
  blockJobSpeedSchema,
  type CreateCheckpoint,
  createCheckpointSchema,
  type FilesystemCount,
  filesystemCountSchema,
  type Filesystems,
  filesystemsSchema,
  type MachineCheckpoint,
  machineCheckpointSchema,
  type MachineStorage,
  machineStorageSchema,
  type ResizeDisk,
  resizeDiskSchema,
  type StartBlockJob,
  startBlockJobSchema,
} from '@rebroid/core/virtual-machines/storage';
import {
  type MachineRef,
  CHECKPOINT_NAME_PATTERN,
  DISK_TARGET_PATTERN,
  type CheckpointDeleteScope,
} from '@rebroid/libvirt-adapter/contracts';
import { errorBody } from '../../common/errors/error-body';
import {
  backupRequestOf,
  blockJobRequestOf,
  checkpointRequestOf,
} from '../dto/machine-storage.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { MachineStorageService } from '../storage/machine-storage.service';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** A target or checkpoint name in the path that no disk or checkpoint can have is not found. */
const matching = (pattern: RegExp, value: string) => {
  if (!pattern.test(value)) throw new NotFoundException();
  return value;
};

const deleteScopes: readonly CheckpointDeleteScope[] = [
  'none',
  'children',
  'children-only',
];

/**
 * A machine's disks and the libvirt operations on them. Administrators only:
 * other callers get not found. Jobs keep running after a call returns; read
 * the storage again to follow them.
 */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/storage',
)
export class MachineStorageController {
  constructor(private readonly storage: MachineStorageService) {}

  @Get()
  @ApiOperation({
    summary:
      'The machine’s disks with sizes, backing chains and block jobs, its checkpoints, and its running domain job and backup. Disk sources include host paths. Administrators only.',
  })
  @ApiOkResponse({ standardSchema: machineStorageSchema })
  async read(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineStorage> {
    return this.storage.read(caller, ref);
  }

  @Post('disks/:target/resize')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Grows a running machine’s disk. 409 `invalid_state` for a smaller size or a machine that is off.',
  })
  @ApiNoContentResponse()
  async resize(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('target') target: string,
    @Body({ schema: resizeDiskSchema }) dto: ResizeDisk,
  ): Promise<void> {
    await this.storage.resizeDisk(
      userContext(caller),
      ref,
      matching(DISK_TARGET_PATTERN, target),
      dto.bytes,
    );
  }

  @Post('disks/:target/job')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Starts a block job on a running machine’s disk: pull, rebase, commit or copy. Answers with its first progress. 409 `disk_chain_changed` when `expectedChainRevision` is stale.',
  })
  @ApiOkResponse({ standardSchema: blockJobResponseSchema })
  async startJob(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('target') target: string,
    @Body({ schema: startBlockJobSchema }) dto: StartBlockJob,
  ): Promise<BlockJobResponse> {
    const request = blockJobRequestOf(dto);
    if ('missing' in request) {
      throw new BadRequestException(
        errorBody(
          'validation',
          dto.kind === 'copy'
            ? 'A copy needs a destination.'
            : 'A commit needs a base, the revision of the chain, and either `active` or a top.',
          { fields: [request.missing] },
        ),
      );
    }
    const job = await this.storage.startBlockJob(
      userContext(caller),
      ref,
      matching(DISK_TARGET_PATTERN, target),
      request,
      dto.expectedChainRevision,
    );
    return { job };
  }

  @Patch('disks/:target/job')
  @HttpCode(204)
  @ApiOperation({ summary: 'Changes a running block job’s speed limit.' })
  @ApiNoContentResponse()
  async setJobSpeed(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('target') target: string,
    @Body({ schema: blockJobSpeedSchema }) dto: BlockJobSpeed,
  ): Promise<void> {
    await this.storage.setBlockJobSpeed(
      userContext(caller),
      ref,
      matching(DISK_TARGET_PATTERN, target),
      dto.bandwidthMiBs,
    );
  }

  @Delete('disks/:target/job')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Ends a disk’s block job. `pivot=true` switches a ready copy or active commit over to its new image; otherwise the disk stays on its original image.',
  })
  @ApiQuery({ name: 'pivot', required: false, type: Boolean })
  @ApiNoContentResponse()
  async endJob(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('target') target: string,
    @Query('pivot', new ParseBoolPipe({ optional: true })) pivot?: boolean,
  ): Promise<void> {
    await this.storage.endBlockJob(
      userContext(caller),
      ref,
      matching(DISK_TARGET_PATTERN, target),
      pivot ?? false,
    );
  }

  @Post('checkpoints')
  @ApiOperation({
    summary:
      'Creates a checkpoint: libvirt tracks which blocks change from now on, so a later backup can copy only those. Disks must be qcow2.',
  })
  @ApiCreatedResponse({ standardSchema: machineCheckpointSchema })
  async createCheckpoint(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: createCheckpointSchema }) dto: CreateCheckpoint,
  ): Promise<MachineCheckpoint> {
    return this.storage.createCheckpoint(
      userContext(caller),
      ref,
      checkpointRequestOf(dto),
    );
  }

  @Delete('checkpoints/:name')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes a checkpoint. `children` also deletes the checkpoints taken after it, `children-only` only those.',
  })
  @ApiQuery({ name: 'children', required: false, enum: deleteScopes })
  @ApiNoContentResponse()
  async deleteCheckpoint(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('name') name: string,
    @Query('children') children?: string,
  ): Promise<void> {
    const scope = deleteScopes.find((entry) => entry === (children ?? 'none'));
    if (!scope) {
      throw new BadRequestException(
        errorBody('validation', 'Unknown checkpoint delete scope.', {
          fields: ['children'],
        }),
      );
    }
    await this.storage.deleteCheckpoint(
      userContext(caller),
      ref,
      matching(CHECKPOINT_NAME_PATTERN, name),
      scope,
    );
  }

  @Post('backup')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Starts a push-mode backup: libvirt writes each included disk to `<destinationDir>/<target>.qcow2` on the machine’s host. The directory must exist and the files must not. Follow it with the storage read; cancel it by aborting the job.',
  })
  @ApiNoContentResponse()
  async backup(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: beginBackupSchema }) dto: BeginBackup,
  ): Promise<void> {
    await this.storage.beginBackup(
      userContext(caller),
      ref,
      backupRequestOf(dto),
    );
  }

  @Delete('job')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Cancels the machine’s running domain job, such as a backup.',
  })
  @ApiNoContentResponse()
  async abortJob(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<void> {
    await this.storage.abortJob(userContext(caller), ref);
  }

  @Post('filesystems/freeze')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Freezes the guest’s filesystems through the guest agent, so a copy of the disks is consistent. Thaw them soon: a frozen guest blocks every write.',
  })
  @ApiOkResponse({ standardSchema: filesystemCountSchema })
  async freeze(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: filesystemsSchema }) dto: Filesystems,
  ): Promise<FilesystemCount> {
    return {
      count: await this.storage.freezeFilesystems(
        userContext(caller),
        ref,
        dto.mountpoints,
      ),
    };
  }

  @Post('filesystems/thaw')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Thaws filesystems frozen through the guest agent.',
  })
  @ApiOkResponse({ standardSchema: filesystemCountSchema })
  async thaw(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: filesystemsSchema }) dto: Filesystems,
  ): Promise<FilesystemCount> {
    return {
      count: await this.storage.thawFilesystems(
        userContext(caller),
        ref,
        dto.mountpoints,
      ),
    };
  }
}
