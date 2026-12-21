import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { SettingsModule } from '../settings/settings.module';
import { FirewallAgentClientService } from './services/firewall-agent-client.service';
import { FirewallFeatureSupportService } from './services/firewall-feature-support.service';

/** The firewall agent's HTTP client, on its own so modules that network policy depends on can read agent health. */
@Module({
  imports: [SettingsModule, FeatureFlagsModule],
  providers: [FirewallFeatureSupportService, FirewallAgentClientService],
  exports: [FirewallAgentClientService],
})
export class FirewallAgentClientModule {}
