import { Inject, Module } from '@nestjs/common';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../../raw-routes/raw-routes.module';
import { SetupStateModule } from '../../setup-state/setup-state.module';
import {
  BACKUP_SETUP_ELIGIBILITY,
  type BackupSetupEligibilityPort,
} from '../contracts/backup-setup-eligibility.port';
import { BackupFilesModule } from '../files/backup-files.module';
import { BackupFilesService } from '../files/backup-files.service';
import { BackupSetupEligibilityService } from './backup-setup-eligibility.service';
import { BackupTransferAuthorizationService } from './backup-transfer-authorization.service';
import { registerBackupTransferRoutes } from './backup-transfer-routes';

/** The edge transfer routes and the services behind them. */
@Module({
  imports: [BackupFilesModule, RawRoutesModule, SetupStateModule],
  providers: [
    BackupTransferAuthorizationService,
    BackupSetupEligibilityService,
    {
      provide: BACKUP_SETUP_ELIGIBILITY,
      useExisting: BackupSetupEligibilityService,
    },
  ],
  exports: [BACKUP_SETUP_ELIGIBILITY],
})
export class BackupTransferModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    authorization: BackupTransferAuthorizationService,
    files: BackupFilesService,
    @Inject(INSTANCE_ADMISSION) admission: InstanceAdmissionPort,
    @Inject(BACKUP_SETUP_ELIGIBILITY)
    setupEligibility: BackupSetupEligibilityPort,
  ) {
    routes.push((fastify) =>
      registerBackupTransferRoutes(fastify, {
        authorization,
        files,
        admission,
        setupEligibility,
      }),
    );
  }
}
