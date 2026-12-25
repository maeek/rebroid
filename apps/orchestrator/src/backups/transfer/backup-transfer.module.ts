import { Inject, Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { AutomationsPersistenceModule } from '../../automations/persistence/automations-persistence.module';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../../raw-routes/raw-routes.module';
import { ContainerWorkspacesModule } from '../../container-workspaces/container-workspaces.module';
import { RemoteDesktopsModule } from '../../remote-desktops/remote-desktops.module';
import { VirtualMachinesModule } from '../../virtual-machines/virtual-machines.module';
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
  imports: [
    AndroidAppsModule,
    AutomationsPersistenceModule,
    BackupFilesModule,
    RawRoutesModule,
    VirtualMachinesModule,
    ContainerWorkspacesModule,
    RemoteDesktopsModule,
  ],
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
