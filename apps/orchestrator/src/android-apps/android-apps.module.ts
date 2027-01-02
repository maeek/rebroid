import { Inject, Module } from '@nestjs/common';
import { AndroidAppsCommonModule } from './common/android-apps-common.module';
import { AndroidAppsController } from './controllers/android-apps.controller';
import { AndroidAppsFacadeService } from './services/android-apps-facade.service';
import { InactivityService } from './services/inactivity.service';
import { AndroidAppsLifecycleModule } from './lifecycle/android-apps-lifecycle.module';
import { AndroidAppsRuntimeNetworkModule } from './network/android-apps-runtime-network.module';
import { AndroidAppsProvisioningModule } from './provisioning/android-apps-provisioning.module';
import { AndroidAppsRuntimeModule } from './runtime/android-apps-runtime.module';
import { AndroidAppsViewerModule } from './viewer/android-apps-viewer.module';
import { ANDROID_APPS_AUTOMATION } from './contracts/android-apps-automation.port';
import { ANDROID_APPS_BACKUP } from './contracts/android-apps-backup.port';
import { AndroidAppsBackupService } from './lifecycle/services/android-apps-backup.service';
import { EXTERNAL_DEVICE_INVENTORY } from './contracts/external-device-inventory.port';
import { ExternalAndroidDevicesService } from './external/devices/external-android-devices.service';
import { ExternalAndroidDevicesModule } from './external/external-android-devices.module';
import { AndroidFeatureShutdownService } from './feature/android-feature-shutdown.service';
import { AndroidFeatureSupportService } from './feature/android-feature-support.service';
import { HostGraphicsService } from './feature/host-graphics.service';
import { AndroidSecurityAuditContribution } from './feature/android-security-audit.contribution';
import { AppConfigModule } from '../config/app-config.module';
import { DockerModule } from '../docker/docker.module';
import { SecurityAuditContributionsModule } from '../security-audit/security-audit-contributions.module';
import {
  RESTORE_MACHINES,
  type RestoreMachines,
} from '../restore-machines/contracts/restore-machines.port';
import { RestoreMachinesModule } from '../restore-machines/restore-machines.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { SettingsModule } from '../settings/settings.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { WorkflowTargetsModule } from '../workflow-targets/workflow-targets.module';
import { ZonesModule } from '../zones/zones.module';
import { AndroidConfiguredDisplay } from './workflows/android-configured-display';
import { AndroidDevicesInRuns } from './workflows/android-devices-in-runs';
import { AndroidTargetPreparationService } from './workflows/android-target-preparation.service';
import { AndroidWorkflowTargetProvider } from './workflows/android-workflow-target.provider';
import { AndroidAppsPersistenceModule } from './persistence/android-apps-persistence.module';

const androidAppsAutomationProvider = {
  provide: ANDROID_APPS_AUTOMATION,
  useExisting: AndroidAppsFacadeService,
};
@Module({
  imports: [
    AndroidAppsCommonModule,
    AndroidAppsViewerModule,
    AndroidAppsRuntimeNetworkModule,
    AndroidAppsProvisioningModule,
    AndroidAppsLifecycleModule,
    AndroidAppsRuntimeModule,
    ExternalAndroidDevicesModule,
    FeatureFlagsModule,
    AppConfigModule,
    DockerModule,
    SecurityAuditContributionsModule,
    SettingsModule,
    RestoreMachinesModule,
    SetupStateModule,
    AndroidAppsPersistenceModule,
    WorkflowTargetsModule,
    ZonesModule,
  ],
  controllers: [AndroidAppsController],
  providers: [
    AndroidAppsFacadeService,
    androidAppsAutomationProvider,
    { provide: ANDROID_APPS_BACKUP, useExisting: AndroidAppsBackupService },
    {
      provide: EXTERNAL_DEVICE_INVENTORY,
      useExisting: ExternalAndroidDevicesService,
    },
    InactivityService,
    AndroidFeatureShutdownService,
    AndroidFeatureSupportService,
    HostGraphicsService,
    AndroidSecurityAuditContribution,
    AndroidConfiguredDisplay,
    AndroidDevicesInRuns,
    AndroidTargetPreparationService,
    AndroidWorkflowTargetProvider,
  ],
  exports: [
    AndroidAppsFacadeService,
    ANDROID_APPS_AUTOMATION,
    ANDROID_APPS_BACKUP,
    EXTERNAL_DEVICE_INVENTORY,
  ],
})
export class AndroidAppsModule {
  constructor(
    @Inject(RESTORE_MACHINES) restoreMachines: RestoreMachines[],
    @Inject(SETUP_STATE) setup: SetupState[],
    devices: AndroidAppsBackupService,
    external: ExternalAndroidDevicesService,
  ) {
    restoreMachines.push(devices);
    setup.push(async () => ({
      device: (await devices.list()).length,
      'external device': (await external.listExternalDevices()).length,
    }));
  }
}
