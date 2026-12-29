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
import {} from '@rebroid/core/contracts/container-workspaces';
import {
  type ScreenPreview,
  screenPreviewSchema,
} from '@rebroid/core/contracts/shared-answers';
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
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceFilesService } from './workspace-files.service';
import { WorkspaceScreenshotsService } from './workspace-screenshots.service';

/** What a running workspace shows without a stream: a picture of its screen, and its files. */
@ApiTags('container-workspaces')
@Controller('container-workspaces/:id')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
@ApiCallerHeaders()
export class WorkspaceFilesController {
  constructor(
    private readonly files: WorkspaceFilesService,
    private readonly screenshots: WorkspaceScreenshotsService,
  ) {}

  @Get('screenshot')
  @ApiOperation({
    summary:
      'A small picture of the screen, which does not count as watching it. 409 `workspace_not_running` unless it runs, and not found while it has no screen yet.',
  })
  @ApiOkResponse({ standardSchema: screenPreviewSchema })
  screenshot(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ScreenPreview> {
    return this.screenshots.take(caller, id);
  }

  @Get('files')
  @ApiOperation({
    summary:
      'A folder of a running workspace, below its home folder, or that folder itself for an empty path. Folders come first. The owner may open the whole home folder. Everybody else, and a workspace whose desktop is locked down, has `Downloads` alone, and `root` says so. 403 when the workspace gives no files or the folder is outside.',
  })
  @ApiOkResponse({ standardSchema: machineFilesSchema })
  list(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: machineFolderQuerySchema }) { path }: MachineFolderQuery,
  ): Promise<MachineFiles> {
    return this.files.list(caller, id, path);
  }

  @Get('files/content')
  @ApiOperation({
    summary:
      'Downloads a file of a running workspace, from the folders that the listing gives.',
  })
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: machineFileQuerySchema }) { path }: MachineFileQuery,
  ): Promise<StreamableFile> {
    const { body, bytes } = await this.files.open(caller, id, path);
    return new StreamableFile(body, {
      type: 'application/octet-stream',
      ...(bytes !== null && { length: bytes }),
    });
  }

  @Post('files')
  @ApiOperation({
    summary:
      'Writes a file into a folder of a running workspace, without a stream. A name that is taken gets a number, except in a workspace that gives no files: it does not say what it has, and replaces the file. 403 when the workspace takes no files or the folder is outside, 413 `payload_too_large` over 64 MiB, and 429 `rate_limited` while four files are on their way.',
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
    @Query({ schema: machineUploadQuerySchema }) query: MachineUploadQuery,
    @Req() request: FastifyRequest,
  ): Promise<MachineUpload> {
    return this.files.upload(caller, id, query, request.raw);
  }
}
