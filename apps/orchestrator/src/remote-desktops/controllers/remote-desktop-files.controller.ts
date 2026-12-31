import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  type StreamableFile,
} from '@nestjs/common';
import {
  type MachineFileQuery,
  machineFileQuerySchema,
  type MachineFiles,
  type MachineFolderQuery,
  machineFolderQuerySchema,
  type MachineUpload,
  type MachineUploadQuery,
  machineUploadQuerySchema,
} from '@rebroid/core/contracts/machine-files';
import type { FastifyRequest } from 'fastify';
import { sendSshFile } from '../../console-sessions/ssh/file-routes';
import { receiveSshFile } from '../../console-sessions/ssh/receive-ssh-file';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';

/** The files of a computer while the caller has a terminal open on it. */
@Controller('remote-desktops/:id/sessions/:sessionId/files')
@RequiresFeature(REMOTE_DESKTOPS_FEATURE)
export class RemoteDesktopFilesController {
  constructor(private readonly sessions: RemoteDesktopSessionsService) {}

  @Get()
  list(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFolderQuerySchema }) { path }: MachineFolderQuery,
  ): Promise<MachineFiles> {
    return this.sessions.filesOf(caller, id, sessionId).list(path);
  }

  @Get('content')
  download(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFileQuerySchema }) { path }: MachineFileQuery,
  ): Promise<StreamableFile> {
    return sendSshFile(this.sessions.filesOf(caller, id, sessionId), path);
  }

  @Post()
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
