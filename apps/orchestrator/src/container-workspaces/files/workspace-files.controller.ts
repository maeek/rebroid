import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import {
  type WorkspaceScreenshot,
  workspaceScreenshotSchema,
} from '@rebroid/core/contracts/container-workspaces';
import {
  type MachineFileQuery,
  machineFileQuerySchema,
  type MachineFiles,
  machineFilesSchema,
  type MachineFolderQuery,
  machineFolderQuerySchema,
} from '@rebroid/core/contracts/machine-files';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceFilesService } from './workspace-files.service';
import { WorkspaceScreenshotsService } from './workspace-screenshots.service';

/** What a running workspace shows without a stream: a picture of its screen and its shared folder. */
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
  @ApiOkResponse({ standardSchema: workspaceScreenshotSchema })
  screenshot(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkspaceScreenshot> {
    return this.screenshots.take(caller, id);
  }

  @Get('files')
  @ApiOperation({
    summary:
      'A folder of the Downloads folder of a running workspace, or that folder itself for an empty path. Folders come first. 403 when the workspace gives no files.',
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
      'Downloads a file from the Downloads folder of a running workspace.',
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
}
