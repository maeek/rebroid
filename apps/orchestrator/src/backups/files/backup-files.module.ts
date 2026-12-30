import { Module } from '@nestjs/common';
import { BackupDefinitionsService } from './backup-definitions.service';
import { BackupFilesService } from './backup-files.service';
import { BackupFilesController } from './controllers/backup-files.controller';

@Module({
  controllers: [BackupFilesController],
  providers: [BackupFilesService, BackupDefinitionsService],
  exports: [BackupFilesService],
})
export class BackupFilesModule {}
