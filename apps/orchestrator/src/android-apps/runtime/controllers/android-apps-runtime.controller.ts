import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  StreamableFile,
  Put,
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
  ApplicationClipboardDto,
  UpdateApplicationClipboardDto,
} from '../dto/application-clipboard.dto';
import { ApplicationLogDto } from '../dto/application-log.dto';
import {
  ApplicationRuntimeFileDownloadDto,
  ApplicationRuntimeFileDto,
  ApplicationRuntimeFileUploadDto,
  CreateApplicationRuntimeDirectoryDto,
  DeleteApplicationRuntimeFileDto,
  RenameApplicationRuntimeFileDto,
} from '../dto/application-runtime-file.dto';
import {
  ApplicationRuntimeDataFileUploadQueryDto,
  ApplicationRuntimeFilesQueryDto,
} from '../dto/application-runtime-files-query.dto';
import { ApplicationScreenshotDto } from '../dto/application-screenshot.dto';
import { AndroidAppsRuntimeAccessService } from '../services/android-apps-runtime-access.service';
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
  constructor(private readonly runtime: AndroidAppsRuntimeAccessService) {}

  @Get(':id/runtime/data-files')
  @ApiOperation({
    summary: 'List entries from the active application data volume.',
  })
  @ApiOkResponse({ type: ApplicationRuntimeFileDto, isArray: true })
  listFiles(
    @Param('id') id: string,
    @Query() query: ApplicationRuntimeFilesQueryDto,
  ) {
    return this.runtime.listFiles(id, query.path);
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
  @ApiOkResponse({ type: ApplicationRuntimeFileUploadDto })
  @ApiRuntimeFileScope()
  uploadFile(
    @Param('id') id: string,
    @Query() query: ApplicationRuntimeDataFileUploadQueryDto,
    @Req() request: FastifyRequest,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ) {
    return this.runtime.uploadFile(
      id,
      request.raw,
      query.path,
      query.overwrite === 'true',
      scope,
    );
  }

  @Post(':id/runtime/data-directories')
  @ApiOperation({ summary: 'Create a directory in the active data volume.' })
  @ApiOkResponse({ type: ApplicationRuntimeFileDto })
  @ApiRuntimeFileScope()
  createDirectory(
    @Param('id') id: string,
    @Body() dto: CreateApplicationRuntimeDirectoryDto,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ) {
    return this.runtime.createDirectory(id, dto.parentPath, dto.name, scope);
  }

  @Patch(':id/runtime/data-files')
  @ApiOperation({ summary: 'Rename a file or directory in place.' })
  @ApiOkResponse({ type: ApplicationRuntimeFileDto })
  @ApiRuntimeFileScope()
  renameFile(
    @Param('id') id: string,
    @Body() dto: RenameApplicationRuntimeFileDto,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ) {
    return this.runtime.renameFile(id, dto.path, dto.name, scope);
  }

  @Delete(':id/runtime/data-files')
  @ApiOperation({
    summary:
      'Permanently delete a file or directory from the active data volume.',
  })
  @ApiOkResponse({ type: DeleteApplicationRuntimeFileDto })
  @ApiRuntimeFileScope()
  deleteFile(
    @Param('id') id: string,
    @Query() query: ApplicationRuntimeFilesQueryDto,
    @RuntimeFileScopeHeader() scope: RuntimeFileScope,
  ) {
    return this.runtime.deleteFile(id, query.path ?? '/data', scope);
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
    @Query() query: ApplicationRuntimeFilesQueryDto,
  ) {
    const preview = await this.runtime.previewFile(id, query.path);
    return new StreamableFile(preview.content, { type: preview.mimeType });
  }

  @Get(':id/runtime/data-files/download')
  @ApiOperation({
    summary: 'Read a file from the active application data volume.',
  })
  @ApiOkResponse({ type: ApplicationRuntimeFileDownloadDto })
  downloadRuntimeFile(
    @Param('id') id: string,
    @Query() query: ApplicationRuntimeFilesQueryDto,
  ) {
    return this.runtime.downloadRuntimeFile(id, query.path);
  }

  @Get(':id/runtime/download-files')
  @ApiOperation({
    summary: 'List files from the application Download directory.',
  })
  @ApiOkResponse({ type: ApplicationRuntimeFileDto, isArray: true })
  listDownloadFiles(
    @Param('id') id: string,
    @Query() query: ApplicationRuntimeFilesQueryDto,
  ) {
    return this.runtime.listDownloadFiles(id, query);
  }

  @Post(':id/runtime/download-files')
  @ApiOperation({
    summary: 'Upload a file to the application Download directory.',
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
  @ApiOkResponse({ type: ApplicationRuntimeFileUploadDto })
  uploadDownloadFile(
    @Param('id') id: string,
    @Query() query: ApplicationRuntimeFilesQueryDto,
    @Req() request: FastifyRequest,
  ) {
    return this.runtime.uploadDownloadFile(id, request.raw, query);
  }

  @Get(':id/runtime/download-files/:fileName')
  @ApiOperation({
    summary: 'Read a file from the application Download directory.',
  })
  @ApiOkResponse({ type: ApplicationRuntimeFileDownloadDto })
  downloadFile(
    @Param('id') id: string,
    @Param('fileName') fileName: string,
    @Query() query: ApplicationRuntimeFilesQueryDto,
  ) {
    return this.runtime.downloadFile(id, fileName, query);
  }

  @Get(':id/runtime/clipboard')
  @ApiOperation({
    summary: 'Read the application clipboard when supported by the runtime.',
  })
  @ApiOkResponse({ type: ApplicationClipboardDto })
  getClipboard(@Param('id') id: string) {
    return this.runtime.getClipboard(id);
  }

  @Put(':id/runtime/clipboard')
  @ApiOperation({
    summary: 'Write the application clipboard when supported by the runtime.',
  })
  @ApiOkResponse({ type: ApplicationClipboardDto })
  setClipboard(
    @Param('id') id: string,
    @Body() dto: UpdateApplicationClipboardDto,
  ) {
    return this.runtime.setClipboard(id, dto.text);
  }

  @Post(':id/runtime/screenshot')
  @ApiOperation({
    summary: 'Capture a PNG screenshot from the application runtime.',
  })
  @ApiOkResponse({ type: ApplicationScreenshotDto })
  screenshot(@Param('id') id: string) {
    return this.runtime.screenshot(id);
  }

  @Get(':id/runtime/logs/container')
  @ApiOperation({
    summary: 'Read recent Docker container logs for an application.',
  })
  @ApiOkResponse({ type: ApplicationLogDto })
  containerLogs(@Param('id') id: string, @Query('tail') tail?: string) {
    return this.runtime.containerLogs(id, tail ? Number(tail) : undefined);
  }

  @Get(':id/runtime/logs/orchestrator')
  @ApiOperation({
    summary: 'Read recent orchestrator lifecycle events for an application.',
  })
  @ApiOkResponse({ type: ApplicationLogDto })
  orchestratorLogs(@Param('id') id: string, @Query('tail') tail?: string) {
    return this.runtime.eventLogs(id, tail ? Number(tail) : undefined);
  }

  @Get(':id/runtime/logs/adb')
  @ApiOperation({
    summary: 'Read recent Android logcat output for a running application.',
  })
  @ApiOkResponse({ type: ApplicationLogDto })
  adbLogs(@Param('id') id: string, @Query('tail') tail?: string) {
    return this.runtime.adbLogs(id, tail ? Number(tail) : undefined);
  }
}
