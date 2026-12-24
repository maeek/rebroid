import { Controller, Delete, Get, HttpCode, Param } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  backupFileSchema,
  type BackupFile,
} from '@rebroid/core/contracts/backup-files';
import { z } from 'zod';
import { BackupFilesService } from '../backup-files.service';

@ApiTags('backups')
@Controller('backups/files')
export class BackupFilesController {
  constructor(private readonly files: BackupFilesService) {}

  @Get()
  @ApiOperation({
    summary: 'List finished backups in the backups directory, newest first.',
  })
  @ApiOkResponse({ standardSchema: z.array(backupFileSchema) })
  list(): Promise<BackupFile[]> {
    return this.files.list();
  }

  @Delete(':fileName')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a backup file.' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  async remove(@Param('fileName') fileName: string) {
    await this.files.remove(fileName);
  }
}
