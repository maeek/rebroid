import { AndroidKeyboardLayoutService } from './services/android-keyboard-layout.service';
import { Module } from '@nestjs/common';
import { ApkModule } from '../../apk/apk.module';
import { AppConfigModule } from '../../config/app-config.module';
import { DisplaySidecarAdbModule } from '../../display-sidecar-adb/display-sidecar-adb.module';
import { DockerModule } from '../../docker/docker.module';
import { SettingsModule } from '../../settings/settings.module';
import { NetworkPolicyModule } from '../../network-policy/network-policy.module';
import { AndroidAppsRuntimeConfigurationService } from './services/android-apps-runtime-configuration.service';
import { AndroidAppsCommonModule } from '../common/android-apps-common.module';
import { AndroidAppsRuntimeNetworkModule } from '../network/android-apps-runtime-network.module';
import { AndroidAppsViewerModule } from '../viewer/android-apps-viewer.module';
import { AndroidAppsProvisioningAndroidService } from './services/android-apps-provisioning-android.service';
import { AndroidAppsApkInstallLifecycleService } from './services/android-apps-apk-install-lifecycle.service';
import { AndroidAppsLibraryApkService } from './services/android-apps-library-apk.service';
import { AndroidAppsProvisioningApkService } from './services/android-apps-provisioning-apk.service';
import { AndroidAppsProvisioningService } from './services/android-apps-provisioning.service';
import { AndroidAppsRuntimeActivationService } from './services/android-apps-runtime-activation.service';

@Module({
  imports: [
    ApkModule,
    AppConfigModule,
    DisplaySidecarAdbModule,
    DockerModule,
    SettingsModule,
    NetworkPolicyModule,
    AndroidAppsCommonModule,
    AndroidAppsRuntimeNetworkModule,
    AndroidAppsViewerModule,
  ],
  providers: [
    AndroidKeyboardLayoutService,
    AndroidAppsProvisioningAndroidService,
    AndroidAppsApkInstallLifecycleService,
    AndroidAppsLibraryApkService,
    AndroidAppsProvisioningApkService,
    AndroidAppsProvisioningService,
    AndroidAppsRuntimeActivationService,
    AndroidAppsRuntimeConfigurationService,
  ],
  exports: [
    AndroidAppsProvisioningAndroidService,
    AndroidAppsApkInstallLifecycleService,
    AndroidAppsLibraryApkService,
    AndroidAppsProvisioningApkService,
    AndroidAppsProvisioningService,
    AndroidAppsRuntimeActivationService,
  ],
})
export class AndroidAppsProvisioningModule {}
