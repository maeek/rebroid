import {
  Controller,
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
  ApiTags,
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
import type { FastifyRequest } from 'fastify';
import { receiveSshFile } from '../../console-sessions/ssh/receive-ssh-file';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';

/** The files of a computer while the caller has a terminal open on it. */
@ApiTags('remote-desktops')
@Controller('remote-desktops/:id/sessions/:sessionId/files')
@RequiresFeature(REMOTE_DESKTOPS_FEATURE)
@ApiCallerHeaders()
export class RemoteDesktopFilesController {
  constructor(private readonly sessions: RemoteDesktopSessionsService) {}

  @Get()
  @ApiOperation({
    summary:
      'A folder of the computer behind an open SSH session of the caller, below the home folder of the account that signed in. Folders come first. 409 `remote_session_not_open` for any other session, 422 `remote_files_unsupported` without SFTP, 404 `remote_file_not_found` and 403 `remote_file_refused` as the computer says, here and below.',
  })
  @ApiOkResponse({ standardSchema: machineFilesSchema })
  list(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFolderQuerySchema }) { path }: MachineFolderQuery,
  ): Promise<MachineFiles> {
    return this.sessions.filesOf(caller, id, sessionId).list(path);
  }

  @Get('content')
  @ApiOperation({ summary: 'Downloads a file of the computer.' })
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFileQuerySchema }) { path }: MachineFileQuery,
  ): Promise<StreamableFile> {
    const { body, bytes } = await this.sessions
      .filesOf(caller, id, sessionId)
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
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineUploadQuerySchema }) query: MachineUploadQuery,
    @Req() request: FastifyRequest,
  ): Promise<MachineUpload> {
    return receiveSshFile(
      this.sessions.filesOf(caller, id, sessionId),
      query,
      request.raw,
    );
  }
}
