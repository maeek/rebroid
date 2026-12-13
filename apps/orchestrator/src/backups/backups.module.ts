import { Module } from '@nestjs/common';
import { BackupFilesModule } from './files/backup-files.module';
import { BackupJobsModule } from './jobs/backup-jobs.module';
import { RestoreModule } from './restore/restore.module';
import { BackupTransferModule } from './transfer/backup-transfer.module';

/** Backup jobs, backup files, their browser transfers and restores. */
@Module({
  imports: [
    BackupFilesModule,
    BackupJobsModule,
    BackupTransferModule,
    RestoreModule,
  ],
  exports: [BackupFilesModule, BackupJobsModule, BackupTransferModule],
})
export class BackupsModule {}
