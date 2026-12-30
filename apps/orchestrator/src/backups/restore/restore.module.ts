import { Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { BrowserEventsModule } from '../../browser-events/browser-events.module';
import { DockerModule } from '../../docker/docker.module';
import { RestoreMachinesModule } from '../../restore-machines/restore-machines.module';
import { BackupFilesModule } from '../files/backup-files.module';
import { BackupJobsModule } from '../jobs/backup-jobs.module';
import { BackupTransferModule } from '../transfer/backup-transfer.module';
import { RestoreController } from './controllers/restore.controller';
import { RestorePreflightService } from './preflight/restore-preflight.service';
import { RestoreStager } from './restore-stager';
import { RESTORE_STAGER } from './restore-stager.port';
import { RestoreService } from './restore.service';

/** Restore preflights, scheduling an in-place restore, its status and result. */
@Module({
  imports: [
    AndroidAppsModule,
    DockerModule,
    BackupFilesModule,
    BackupJobsModule,
    BackupTransferModule,
    BrowserEventsModule,
    RestoreMachinesModule,
  ],
  controllers: [RestoreController],
  providers: [
    RestoreStager,
    { provide: RESTORE_STAGER, useExisting: RestoreStager },
    RestorePreflightService,
    RestoreService,
  ],
})
export class RestoreModule {}
