import { Module } from '@nestjs/common';
import { AndroidAppsPersistenceModule } from '../android-apps/persistence/android-apps-persistence.module';
import { DockerModule } from '../docker/docker.module';
import { SettingsModule } from '../settings/settings.module';
import { NetworkPolicyService } from './services/network-policy.service';
import { FirewallAgentClientModule } from './firewall-agent-client.module';
import { NetworkPolicyBootstrapService } from './services/network-policy-bootstrap.service';
import { NetworkPolicyRuntimeService } from './services/network-policy-runtime.service';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { EgressGatewaysModule } from '../egress-gateways/egress-gateways.module';

@Module({
  imports: [
    DockerModule,
    AndroidAppsPersistenceModule,
    SettingsModule,
    FeatureFlagsModule,
    FirewallAgentClientModule,
    EgressGatewaysModule,
  ],
  providers: [
    NetworkPolicyService,
    NetworkPolicyBootstrapService,
    NetworkPolicyRuntimeService,
  ],
  exports: [FirewallAgentClientModule, NetworkPolicyService],
})
export class NetworkPolicyModule {}
