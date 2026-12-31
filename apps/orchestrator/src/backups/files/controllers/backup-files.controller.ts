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
import { type BackupFile } from '@rebroid/core/contracts/backup-files';
import {
  downloadBackupDefinitionsSchema,
  type DownloadBackupDefinitions,
} from '@rebroid/core/contracts/backups';
import { BackupDefinitionsService } from '../backup-definitions.service';
import { BackupFilesService } from '../backup-files.service';

@Controller('backups/files')
export class BackupFilesController {
  constructor(
    private readonly files: BackupFilesService,
    private readonly definitions: BackupDefinitionsService,
  ) {}

  @Get()
  list(): Promise<BackupFile[]> {
    return this.files.list();
  }

  /**
   * A zip with the definitions of virtual machines, networks and storage that
   * the backup holds. 422 `backup_passphrase_wrong` when the passphrase does
   * not open an encrypted backup.
   */
  @Post(':fileName/definitions')
  @HttpCode(200)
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
  async remove(@Param('fileName') fileName: string) {
    await this.files.remove(fileName);
  }
}
