import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { ApkModule } from '../../apk/apk.module';
import { ContainerImagesModule } from '../../container-images/container-images.module';
import { DockerModule } from '../../docker/docker.module';
import { BackupFilesModule } from '../files/backup-files.module';
import { BackupJobsController } from './controllers/backup-jobs.controller';
import { BackupJob } from './entities/backup-job.entity';
import { BackupJobsRepository } from './persistence/backup-jobs.repository';
import { BackupArchiveBuilder } from './services/backup-archive-builder.service';
import { BackupEstimateService } from './services/backup-estimate.service';
import { BackupJobService } from './services/backup-job.service';
import { BackupSourcesService } from './services/backup-sources.service';
import { MachineDefinitionsModule } from '../../machine-definitions/machine-definitions.module';
import { JobLogModule } from '../../job-log/job-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([BackupJob]),
    AndroidAppsModule,
    ApkModule,
    ContainerImagesModule,
    DockerModule,
    BackupFilesModule,
    JobLogModule,
    MachineDefinitionsModule,
  ],
  controllers: [BackupJobsController],
  providers: [
    BackupJobsRepository,
    BackupSourcesService,
    BackupEstimateService,
    BackupArchiveBuilder,
    BackupJobService,
  ],
  exports: [BackupJobService],
})
export class BackupJobsModule {}
