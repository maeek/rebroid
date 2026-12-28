import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  StreamableFile,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  createRuntimeDirectorySchema,
  renameRuntimeFileSchema,
  runtimeFileDownloadSchema,
  runtimeFileRemovalSchema,
  runtimeFileSchema,
  runtimeFilesQuerySchema,
  runtimeFileUploadQuerySchema,
  runtimeFileUploadSchema,
  runtimeLogSchema,
  runtimeScreenshotSchema,
  type CreateRuntimeDirectory,
  type RenameRuntimeFile,
  type RuntimeFile,
  type RuntimeFileDownload,
  type RuntimeFileRemoval,
  type RuntimeFilesQuery,
  type RuntimeFileUpload,
  type RuntimeFileUploadQuery,
  type RuntimeLog,
  type RuntimeScreenshot,
} from '@rebroid/core/contracts/android-runtime';
import { z } from 'zod';
import { AndroidAppsRuntimeDiagnosticsService } from '../services/android-apps-runtime-diagnostics.service';
import { RuntimeDataFilesService } from '../services/runtime-data-files.service';
import type { RuntimeFileScope } from '../utils/runtime-file-path';
import {
  ApiRuntimeFileScope,
  RuntimeFileScopeHeader,
} from './runtime-file-scope-header';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('app-runtime')
@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsRuntimeController {
  constructor(
    private readonly dataFiles: RuntimeDataFilesService,
    private readonly diagnostics: AndroidAppsRuntimeDiagnosticsService,
  ) {}

  @Get(':id/runtime/data-files')
  @ApiOperation({
    summary: 'List entries from the active application data volume.',
  })
  @ApiOkResponse({ standardSchema: z.array(runtimeFileSchema) })
  listFiles(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
  ): Promise<RuntimeFile[]> {
    return this.dataFiles.listFiles(id, query.path);
  }

  @Post(':id/runtime/data-files')
  @ApiOperation({
    summary: 'Upload a file into a directory in the active data volume.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOkResponse({ standardSchema: runtimeFileUploadSchema })
  @ApiRuntimeFileScope()
  uploadFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFileUploadQuerySchema })
    query: RuntimeFileUploadQuery,
    @Req() request: FastifyRequest,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFileUpload> {
    return this.dataFiles.uploadFile(
      id,
      request.raw,
      query.path,
      query.overwrite === 'true',
      scope,
    );
  }

  @Post(':id/runtime/data-directories')
  @ApiOperation({ summary: 'Create a directory in the active data volume.' })
  @ApiOkResponse({ standardSchema: runtimeFileSchema })
  @ApiRuntimeFileScope()
  createDirectory(
    @Param('id') id: string,
    @Body({ schema: createRuntimeDirectorySchema }) dto: CreateRuntimeDirectory,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFile> {
    return this.dataFiles.createDirectory(id, dto.parentPath, dto.name, scope);
  }

  @Patch(':id/runtime/data-files')
  @ApiOperation({ summary: 'Rename a file or directory in place.' })
  @ApiOkResponse({ standardSchema: runtimeFileSchema })
  @ApiRuntimeFileScope()
  renameFile(
    @Param('id') id: string,
    @Body({ schema: renameRuntimeFileSchema }) dto: RenameRuntimeFile,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFile> {
    return this.dataFiles.renameFile(id, dto.path, dto.name, scope);
  }

  @Delete(':id/runtime/data-files')
  @ApiOperation({
    summary:
      'Permanently delete a file or directory from the active data volume.',
  })
  @ApiOkResponse({ standardSchema: runtimeFileRemovalSchema })
  @ApiRuntimeFileScope()
  deleteFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFileRemoval> {
    return this.dataFiles.deleteFile(id, query.path ?? '/data', scope);
  }

  @Get(':id/runtime/data-files/preview')
  @ApiOperation({ summary: 'Create a bounded WebP preview for an image file.' })
  @ApiOkResponse({
    content: {
      'image/webp': { schema: { type: 'string', format: 'binary' } },
    },
  })
  async previewFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
  ) {
    const preview = await this.dataFiles.previewFile(id, query.path);
    return new StreamableFile(preview.content, { type: preview.mimeType });
  }

  @Get(':id/runtime/data-files/download')
  @ApiOperation({
    summary: 'Read a file from the active application data volume.',
  })
  @ApiOkResponse({ standardSchema: runtimeFileDownloadSchema })
  downloadRuntimeFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
  ): Promise<RuntimeFileDownload> {
    return this.dataFiles.downloadRuntimeFile(id, query.path);
  }

  @Post(':id/runtime/screenshot')
  @ApiOperation({
    summary: 'Capture a PNG screenshot from the application runtime.',
  })
  @ApiOkResponse({ standardSchema: runtimeScreenshotSchema })
  screenshot(@Param('id') id: string): Promise<RuntimeScreenshot> {
    return this.diagnostics.screenshot(id);
  }

  @Get(':id/runtime/logs/container')
  @ApiOperation({
    summary: 'Read recent Docker container logs for an application.',
  })
  @ApiOkResponse({ standardSchema: runtimeLogSchema })
  containerLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
  ): Promise<RuntimeLog> {
    return this.diagnostics.containerLogs(id, tail ? Number(tail) : undefined);
  }

  @Get(':id/runtime/logs/orchestrator')
  @ApiOperation({
    summary: 'Read recent orchestrator lifecycle events for an application.',
  })
  @ApiOkResponse({ standardSchema: runtimeLogSchema })
  orchestratorLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
  ): Promise<RuntimeLog> {
    return this.diagnostics.eventLogs(id, tail ? Number(tail) : undefined);
  }

  @Get(':id/runtime/logs/adb')
  @ApiOperation({
    summary: 'Read recent Android logcat output for a running application.',
  })
  @ApiOkResponse({ standardSchema: runtimeLogSchema })
  adbLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
  ): Promise<RuntimeLog> {
    return this.diagnostics.adbLogs(id, tail ? Number(tail) : undefined);
  }
}
