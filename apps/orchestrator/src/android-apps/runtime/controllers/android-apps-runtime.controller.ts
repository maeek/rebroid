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
  createRuntimeDirectorySchema,
  renameRuntimeFileSchema,
  runtimeFilesQuerySchema,
  runtimeFileUploadQuerySchema,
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
import { AndroidAppsRuntimeDiagnosticsService } from '../services/android-apps-runtime-diagnostics.service';
import { RuntimeDataFilesService } from '../services/runtime-data-files.service';
import type { RuntimeFileScope } from '../utils/runtime-file-path';
import { RuntimeFileScopeHeader } from './runtime-file-scope-header';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsRuntimeController {
  constructor(
    private readonly dataFiles: RuntimeDataFilesService,
    private readonly diagnostics: AndroidAppsRuntimeDiagnosticsService,
  ) {}

  @Get(':id/runtime/data-files')
  listFiles(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
  ): Promise<RuntimeFile[]> {
    return this.dataFiles.listFiles(id, query.path);
  }

  @Post(':id/runtime/data-files')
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
  createDirectory(
    @Param('id') id: string,
    @Body({ schema: createRuntimeDirectorySchema }) dto: CreateRuntimeDirectory,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFile> {
    return this.dataFiles.createDirectory(id, dto.parentPath, dto.name, scope);
  }

  @Patch(':id/runtime/data-files')
  renameFile(
    @Param('id') id: string,
    @Body({ schema: renameRuntimeFileSchema }) dto: RenameRuntimeFile,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFile> {
    return this.dataFiles.renameFile(id, dto.path, dto.name, scope);
  }

  @Delete(':id/runtime/data-files')
  deleteFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ): Promise<RuntimeFileRemoval> {
    return this.dataFiles.deleteFile(id, query.path ?? '/data', scope);
  }

  @Get(':id/runtime/data-files/preview')
  async previewFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
  ) {
    const preview = await this.dataFiles.previewFile(id, query.path);
    return new StreamableFile(preview.content, { type: preview.mimeType });
  }

  @Get(':id/runtime/data-files/download')
  downloadRuntimeFile(
    @Param('id') id: string,
    @Query({ schema: runtimeFilesQuerySchema }) query: RuntimeFilesQuery,
  ): Promise<RuntimeFileDownload> {
    return this.dataFiles.downloadRuntimeFile(id, query.path);
  }

  @Post(':id/runtime/screenshot')
  screenshot(@Param('id') id: string): Promise<RuntimeScreenshot> {
    return this.diagnostics.screenshot(id);
  }

  @Get(':id/runtime/logs/container')
  containerLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
  ): Promise<RuntimeLog> {
    return this.diagnostics.containerLogs(id, tail ? Number(tail) : undefined);
  }

  @Get(':id/runtime/logs/orchestrator')
  orchestratorLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
  ): Promise<RuntimeLog> {
    return this.diagnostics.eventLogs(id, tail ? Number(tail) : undefined);
  }

  @Get(':id/runtime/logs/adb')
  adbLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
  ): Promise<RuntimeLog> {
    return this.diagnostics.adbLogs(id, tail ? Number(tail) : undefined);
  }
}
