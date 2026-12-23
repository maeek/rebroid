import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { SettingsModule } from '../settings/settings.module';
import { NetworkPolicyService } from './services/network-policy.service';
import { FirewallAgentClientModule } from './firewall-agent-client.module';
import { NetworkPolicyTargetsModule } from './network-policy-targets.module';
import { NetworkPolicyBootstrapService } from './services/network-policy-bootstrap.service';
import { NetworkPolicyRuntimeService } from './services/network-policy-runtime.service';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { EgressGatewaysModule } from '../egress-gateways/egress-gateways.module';

@Module({
  imports: [
    DockerModule,
    NetworkPolicyTargetsModule,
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
