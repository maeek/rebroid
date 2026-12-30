import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  backupFileSchema,
  type BackupFile,
} from '@rebroid/core/contracts/backup-files';
import {
  downloadBackupDefinitionsSchema,
  type DownloadBackupDefinitions,
} from '@rebroid/core/contracts/backups';
import { z } from 'zod';
import { BackupDefinitionsService } from '../backup-definitions.service';
import { BackupFilesService } from '../backup-files.service';

@ApiTags('backups')
@Controller('backups/files')
export class BackupFilesController {
  constructor(
    private readonly files: BackupFilesService,
    private readonly definitions: BackupDefinitionsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List finished backups in the backups directory, newest first.',
  })
  @ApiOkResponse({ standardSchema: z.array(backupFileSchema) })
  list(): Promise<BackupFile[]> {
    return this.files.list();
  }

  @Post(':fileName/definitions')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'A zip with the definitions of virtual machines, networks and storage that the backup holds. 422 `backup_passphrase_wrong` when the passphrase does not open an encrypted backup.',
  })
  @ApiProduces('application/zip')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse()
  async downloadDefinitions(
    @Param('fileName') fileName: string,
    @Body({ schema: downloadBackupDefinitionsSchema })
    { passphrase }: DownloadBackupDefinitions,
  ): Promise<StreamableFile> {
    const content = await this.definitions.archive(fileName, passphrase);
    return new StreamableFile(content, {
      type: 'application/zip',
      length: content.length,
    });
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
