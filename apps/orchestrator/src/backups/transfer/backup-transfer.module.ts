import { Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { AutomationsPersistenceModule } from '../../automations/persistence/automations-persistence.module';
import { VirtualMachinesModule } from '../../virtual-machines/virtual-machines.module';
import { BACKUP_SETUP_ELIGIBILITY } from '../contracts/backup-setup-eligibility.port';
import { BackupFilesModule } from '../files/backup-files.module';
import { BackupSetupEligibilityService } from './backup-setup-eligibility.service';
import { BackupTransferAuthorizationService } from './backup-transfer-authorization.service';

/** Services behind the edge transfer routes that main.ts registers on Fastify. */
@Module({
  imports: [
    AndroidAppsModule,
    AutomationsPersistenceModule,
    BackupFilesModule,
    VirtualMachinesModule,
  ],
  providers: [
    BackupTransferAuthorizationService,
    BackupSetupEligibilityService,
    {
      provide: BACKUP_SETUP_ELIGIBILITY,
      useExisting: BackupSetupEligibilityService,
    },
  ],
  exports: [BackupTransferAuthorizationService, BACKUP_SETUP_ELIGIBILITY],
})
export class BackupTransferModule {}
