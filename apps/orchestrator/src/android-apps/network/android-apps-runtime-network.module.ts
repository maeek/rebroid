import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { DockerModule } from '../../docker/docker.module';
import { NetworkPolicyModule } from '../../network-policy/network-policy.module';
import { AndroidAppsCommonModule } from '../common/android-apps-common.module';
import { AndroidAppsViewerModule } from '../viewer/android-apps-viewer.module';
import { AndroidAppsNetworkController } from './controllers/android-apps-network.controller';
import { AndroidAppsNetworkPolicyService } from './services/android-apps-network-policy.service';
import { AndroidAppsRuntimeNetworkService } from './services/android-apps-runtime-network.service';
import { AndroidAppsEgressRouteService } from './services/android-apps-egress-route.service';
import { EgressGatewaysModule } from '../../egress-gateways/egress-gateways.module';
import { AndroidAppsPersistenceModule } from '../persistence/android-apps-persistence.module';

@Module({
  imports: [
    FeatureFlagsModule,
    DockerModule,
    NetworkPolicyModule,
    AndroidAppsCommonModule,
    AndroidAppsViewerModule,
    AndroidAppsPersistenceModule,
    EgressGatewaysModule,
  ],
  controllers: [AndroidAppsNetworkController],
  providers: [
    AndroidAppsNetworkPolicyService,
    AndroidAppsRuntimeNetworkService,
    AndroidAppsEgressRouteService,
  ],
  exports: [
    AndroidAppsNetworkPolicyService,
    AndroidAppsRuntimeNetworkService,
    AndroidAppsEgressRouteService,
  ],
})
export class AndroidAppsRuntimeNetworkModule {}
