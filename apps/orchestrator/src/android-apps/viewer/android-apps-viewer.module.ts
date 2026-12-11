import { Module } from '@nestjs/common';
import { DisplaySidecarAdbModule } from '../../display-sidecar-adb/display-sidecar-adb.module';
import { DockerModule } from '../../docker/docker.module';
import { MetricsModule } from '../../metrics/metrics.module';
import { NetworkPolicyModule } from '../../network-policy/network-policy.module';
import { SettingsModule } from '../../settings/settings.module';
import { AndroidAppsCommonModule } from '../common/android-apps-common.module';
import { AndroidAppsViewerController } from './controllers/android-apps-viewer.controller';
import { AndroidAppsDisplaySidecarService } from './services/android-apps-display-sidecar.service';
import { AndroidAppsSidecarAdbService } from './services/android-apps-sidecar-adb.service';
import { AndroidAppsViewerAdbTargetService } from './services/android-apps-viewer-adb-target.service';
import { AndroidAppsViewerNetworkService } from './services/android-apps-viewer-network.service';
import { AndroidAppsViewerService } from './services/android-apps-viewer.service';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';

@Module({
  imports: [
    DisplaySidecarAdbModule,
    DockerModule,
    MetricsModule,
    NetworkPolicyModule,
    SettingsModule,
    AndroidAppsCommonModule,
    FeatureFlagsModule,
  ],
  controllers: [AndroidAppsViewerController],
  providers: [
    AndroidAppsViewerAdbTargetService,
    AndroidAppsViewerNetworkService,
    AndroidAppsDisplaySidecarService,
    AndroidAppsSidecarAdbService,
    AndroidAppsViewerService,
  ],
  exports: [
    AndroidAppsViewerNetworkService,
    AndroidAppsDisplaySidecarService,
    AndroidAppsSidecarAdbService,
    AndroidAppsViewerService,
  ],
})
export class AndroidAppsViewerModule {}
