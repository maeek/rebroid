import { Inject, Module } from '@nestjs/common';
import { AndroidAppsCommonModule } from './common/android-apps-common.module';
import { AndroidAppsController } from './controllers/android-apps.controller';
import { AndroidAppsFacadeService } from './services/android-apps-facade.service';
import { AndroidAppsService } from './android-apps.service';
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
import { AndroidSecurityAuditContribution } from './feature/android-security-audit.contribution';
import { AppConfigModule } from '../config/app-config.module';
import { DockerModule } from '../docker/docker.module';
import { SecurityAuditContributionsModule } from '../security-audit/security-audit-contributions.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { SettingsModule } from '../settings/settings.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { WorkflowTargetsModule } from '../workflow-targets/workflow-targets.module';
import { AndroidTargetPreparationService } from './workflows/android-target-preparation.service';
import { AndroidWorkflowTargetProvider } from './workflows/android-workflow-target.provider';
import { AndroidAppsPersistenceModule } from './persistence/android-apps-persistence.module';

const androidAppsServiceProvider = {
  provide: AndroidAppsService,
  useExisting: AndroidAppsFacadeService,
};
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
    SetupStateModule,
    AndroidAppsPersistenceModule,
    WorkflowTargetsModule,
  ],
  controllers: [AndroidAppsController],
  providers: [
    AndroidAppsFacadeService,
    androidAppsServiceProvider,
    androidAppsAutomationProvider,
    { provide: ANDROID_APPS_BACKUP, useExisting: AndroidAppsBackupService },
    {
      provide: EXTERNAL_DEVICE_INVENTORY,
      useExisting: ExternalAndroidDevicesService,
    },
    InactivityService,
    AndroidFeatureShutdownService,
    AndroidFeatureSupportService,
    AndroidSecurityAuditContribution,
    AndroidTargetPreparationService,
    AndroidWorkflowTargetProvider,
  ],
  exports: [
    AndroidAppsService,
    AndroidAppsFacadeService,
    ANDROID_APPS_AUTOMATION,
    ANDROID_APPS_BACKUP,
    EXTERNAL_DEVICE_INVENTORY,
  ],
})
export class AndroidAppsModule {
  constructor(
    @Inject(SETUP_STATE) setup: SetupState[],
    devices: AndroidAppsBackupService,
    external: ExternalAndroidDevicesService,
  ) {
    setup.push(async () => ({
      device: (await devices.listDevices()).length,
      'external device': (await external.listExternalDevices()).length,
    }));
  }
}
