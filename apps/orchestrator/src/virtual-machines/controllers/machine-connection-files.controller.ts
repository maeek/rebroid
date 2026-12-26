import {
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
} from '@nestjs/swagger';
import {
  type MachineFileQuery,
  machineFileQuerySchema,
  type MachineFiles,
  machineFilesSchema,
  type MachineFolderQuery,
  machineFolderQuerySchema,
  type MachineUpload,
  type MachineUploadQuery,
  machineUploadQuerySchema,
  machineUploadSchema,
} from '@rebroid/core/contracts/machine-files';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type { FastifyRequest } from 'fastify';
import { receiveSshFile } from '../../console-sessions/ssh/receive-ssh-file';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** The files of a machine while the caller has a terminal open on one of its connections. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/connections/:id/sessions/:sessionId/files',
)
@RequiresFeature(VIRTUAL_MACHINES_FEATURE, 'feature.remote-desktops')
export class MachineConnectionFilesController {
  constructor(private readonly sessions: ConsoleSessionService) {}

  @Get()
  @ApiOperation({
    summary:
      'A folder of the computer behind an open SSH session of the caller, below the home folder of the account that signed in. Folders come first. 409 `remote_session_not_open` for any other session, 422 `remote_files_unsupported` without SFTP, 404 `remote_file_not_found` and 403 `remote_file_refused` as the computer says, here and below.',
  })
  @ApiOkResponse({ standardSchema: machineFilesSchema })
  list(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFolderQuerySchema }) { path }: MachineFolderQuery,
  ): Promise<MachineFiles> {
    return this.sessions.filesOf(caller, ref, id, sessionId).list(path);
  }

  @Get('content')
  @ApiOperation({ summary: 'Downloads a file of the computer.' })
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFileQuerySchema }) { path }: MachineFileQuery,
  ): Promise<StreamableFile> {
    const { body, bytes } = await this.sessions
      .filesOf(caller, ref, id, sessionId)
      .open(path);
    return new StreamableFile(body, {
      type: 'application/octet-stream',
      ...(bytes !== null && { length: bytes }),
    });
  }

  @Post()
  @ApiOperation({
    summary:
      'Writes a new file into a folder of the computer. A name that is taken gets a number. 413 `payload_too_large` over 256 MiB, and 429 `rate_limited` while four files are on their way.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiCreatedResponse({ standardSchema: machineUploadSchema })
  upload(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineUploadQuerySchema }) query: MachineUploadQuery,
    @Req() request: FastifyRequest,
  ): Promise<MachineUpload> {
    return receiveSshFile(
      this.sessions.filesOf(caller, ref, id, sessionId),
      query,
      request.raw,
    );
  }
}
