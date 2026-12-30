import {
  Controller,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  type StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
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
import {
  DownloadFileRoute,
  ListFilesRoute,
  sendSshFile,
  UploadFileRoute,
} from '../../console-sessions/ssh/file-routes';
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

  @ListFilesRoute()
  list(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFolderQuerySchema }) { path }: MachineFolderQuery,
  ): Promise<MachineFiles> {
    return this.sessions.filesOf(caller, id, sessionId).list(path);
  }

  @DownloadFileRoute()
  download(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFileQuerySchema }) { path }: MachineFileQuery,
  ): Promise<StreamableFile> {
    return sendSshFile(this.sessions.filesOf(caller, id, sessionId), path);
  }

  @UploadFileRoute()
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
