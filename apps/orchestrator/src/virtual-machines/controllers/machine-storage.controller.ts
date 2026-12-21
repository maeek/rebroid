import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseBoolPipe,
  Patch,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { errorBody } from '../../common/errors/error-body';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  CHECKPOINT_NAME_PATTERN,
  DISK_TARGET_PATTERN,
  type CheckpointDeleteScope,
} from '../../libvirt/contracts/libvirt-machine-storage';
import {
  BeginBackupDto,
  BlockJobResponseDto,
  BlockJobSpeedDto,
  CreateCheckpointDto,
  FilesystemCountDto,
  FilesystemsDto,
  MachineCheckpointDto,
  MachineStorageDto,
  ResizeDiskDto,
  StartBlockJobDto,
  backupRequestOf,
  blockJobRequestOf,
  checkpointRequestOf,
  machineStorageDto,
} from '../dto/machine-storage.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { MachineStorageService } from '../storage/machine-storage.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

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
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid/storage')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class MachineStorageController {
  constructor(private readonly storage: MachineStorageService) {}

  @Get()
  @ApiOperation({
    summary:
      'The machine’s disks with sizes, backing chains and block jobs, its checkpoints, and its running domain job and backup. Disk sources include host paths. Administrators only.',
  })
  @ApiOkResponse({ type: MachineStorageDto })
  async read(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineStorageDto> {
    return machineStorageDto(await this.storage.read(caller, { hostId, uuid }));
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('target') target: string,
    @Body() dto: ResizeDiskDto,
  ): Promise<void> {
    await this.storage.resizeDisk(
      userContext(caller),
      { hostId, uuid },
      matching(DISK_TARGET_PATTERN, target),
      dto.bytes,
    );
  }

  @Post('disks/:target/job')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Starts a block job on a running machine’s disk: pull, rebase, commit or copy. Answers with its first progress.',
  })
  @ApiOkResponse({ type: BlockJobResponseDto })
  async startJob(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('target') target: string,
    @Body() dto: StartBlockJobDto,
  ): Promise<BlockJobResponseDto> {
    const request = blockJobRequestOf(dto);
    if (!request) {
      throw new BadRequestException(
        errorBody('validation', 'A copy needs a destination.', {
          fields: ['destination'],
        }),
      );
    }
    const job = await this.storage.startBlockJob(
      userContext(caller),
      { hostId, uuid },
      matching(DISK_TARGET_PATTERN, target),
      request,
    );
    return { job };
  }

  @Patch('disks/:target/job')
  @HttpCode(204)
  @ApiOperation({ summary: 'Changes a running block job’s speed limit.' })
  @ApiNoContentResponse()
  async setJobSpeed(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('target') target: string,
    @Body() dto: BlockJobSpeedDto,
  ): Promise<void> {
    await this.storage.setBlockJobSpeed(
      userContext(caller),
      { hostId, uuid },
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Param('target') target: string,
    @Query('pivot', new ParseBoolPipe({ optional: true })) pivot?: boolean,
  ): Promise<void> {
    await this.storage.endBlockJob(
      userContext(caller),
      { hostId, uuid },
      matching(DISK_TARGET_PATTERN, target),
      pivot ?? false,
    );
  }

  @Post('checkpoints')
  @ApiOperation({
    summary:
      'Creates a checkpoint: libvirt tracks which blocks change from now on, so a later backup can copy only those. Disks must be qcow2.',
  })
  @ApiOkResponse({ type: MachineCheckpointDto })
  async createCheckpoint(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: CreateCheckpointDto,
  ): Promise<MachineCheckpointDto> {
    return this.storage.createCheckpoint(
      userContext(caller),
      { hostId, uuid },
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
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
      { hostId, uuid },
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: BeginBackupDto,
  ): Promise<void> {
    await this.storage.beginBackup(
      userContext(caller),
      { hostId, uuid },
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<void> {
    await this.storage.abortJob(userContext(caller), { hostId, uuid });
  }

  @Post('filesystems/freeze')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Freezes the guest’s filesystems through the guest agent, so a copy of the disks is consistent. Thaw them soon: a frozen guest blocks every write.',
  })
  @ApiOkResponse({ type: FilesystemCountDto })
  async freeze(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: FilesystemsDto,
  ): Promise<FilesystemCountDto> {
    return {
      count: await this.storage.freezeFilesystems(
        userContext(caller),
        { hostId, uuid },
        dto.mountpoints,
      ),
    };
  }

  @Post('filesystems/thaw')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Thaws filesystems frozen through the guest agent.',
  })
  @ApiOkResponse({ type: FilesystemCountDto })
  async thaw(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: FilesystemsDto,
  ): Promise<FilesystemCountDto> {
    return {
      count: await this.storage.thawFilesystems(
        userContext(caller),
        { hostId, uuid },
        dto.mountpoints,
      ),
    };
  }
}
