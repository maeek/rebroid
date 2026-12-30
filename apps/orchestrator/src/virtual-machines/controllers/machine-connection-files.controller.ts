import {
  Param,
  ParseUUIDPipe,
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
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type { FastifyRequest } from 'fastify';
import {
  DownloadFileRoute,
  ListFilesRoute,
  sendSshFile,
  UploadFileRoute,
} from '../../console-sessions/ssh/file-routes';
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

  @ListFilesRoute()
  list(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFolderQuerySchema }) { path }: MachineFolderQuery,
  ): Promise<MachineFiles> {
    return this.sessions.filesOf(caller, ref, id, sessionId).list(path);
  }

  @DownloadFileRoute()
  download(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query({ schema: machineFileQuerySchema }) { path }: MachineFileQuery,
  ): Promise<StreamableFile> {
    return sendSshFile(this.sessions.filesOf(caller, ref, id, sessionId), path);
  }

  @UploadFileRoute()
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
