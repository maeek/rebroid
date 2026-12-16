import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AndroidAppsPersistenceModule } from '../android-apps/persistence/android-apps-persistence.module';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { SettingsModule } from '../settings/settings.module';
import { ApkController } from './controllers/apk.controller';
import { APK_PACKAGE_INSPECTION } from './contracts/apk-package-inspection.port';
import { APK_CATALOG } from './contracts/apk-catalog.port';
import { APK_BACKUP_SOURCE } from './contracts/apk-backup-source.port';
import { UploadedApk } from './entities/uploaded-apk.entity';
import { ApkBlockRule } from './entities/apk-block-rule.entity';
import { ApkBlockRulesRepository } from './persistence/apk-block-rules.repository';
import { ApkBlockPolicyService } from './services/apk-block-policy.service';
import { ApkLibraryService } from './services/apk-library.service';
import { UploadedApksRepository } from './persistence/uploaded-apks.repository';
import { ApkArchiveService } from './services/apk-archive.service';
import { ApkCatalogService } from './services/apk-catalog.service';
import { ApkIconExtractorService } from './services/apk-icon-extractor.service';
import { ApkGooglePlayServicesAnalyzerService } from './services/apk-google-play-services-analyzer.service';
import { ApkManifestReaderService } from './services/apk-manifest-reader.service';
import { ApkScheduledTaskActions } from './services/apk-scheduled-task-actions';
import { ApkStorageService } from './services/apk-storage.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([UploadedApk, ApkBlockRule]),
    AndroidAppsPersistenceModule,
    SettingsModule,
    ScheduledTaskActionsModule,
  ],
  controllers: [ApkController],
  providers: [
    ApkBlockRulesRepository,
    ApkBlockPolicyService,
    ApkLibraryService,
    UploadedApksRepository,
    ApkArchiveService,
    ApkCatalogService,
    ApkIconExtractorService,
    ApkGooglePlayServicesAnalyzerService,
    ApkManifestReaderService,
    ApkStorageService,
    ApkScheduledTaskActions,
    {
      provide: APK_PACKAGE_INSPECTION,
      useExisting: ApkIconExtractorService,
    },
    {
      provide: APK_CATALOG,
      useExisting: ApkCatalogService,
    },
    { provide: APK_BACKUP_SOURCE, useExisting: ApkStorageService },
  ],
  exports: [APK_CATALOG, APK_PACKAGE_INSPECTION, APK_BACKUP_SOURCE],
})
export class ApkModule {}
