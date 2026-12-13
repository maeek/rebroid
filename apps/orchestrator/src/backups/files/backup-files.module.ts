import { Module } from '@nestjs/common';
import { BackupFilesService } from './backup-files.service';
import { BackupFilesController } from './controllers/backup-files.controller';

@Module({
  controllers: [BackupFilesController],
  providers: [BackupFilesService],
  exports: [BackupFilesService],
})
export class BackupFilesModule {}
