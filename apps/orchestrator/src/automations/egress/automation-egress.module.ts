import { Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { EgressGatewaysModule } from '../../egress-gateways/egress-gateways.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { AutomationsPersistenceModule } from '../persistence/automations-persistence.module';
import { AutomationEgressRoutesService } from './automation-egress-routes.service';

/** Run-scoped egress gateway switches and their restores. */
@Module({
  imports: [
    AndroidAppsModule,
    EgressGatewaysModule,
    FeatureFlagsModule,
    AutomationsPersistenceModule,
  ],
  providers: [AutomationEgressRoutesService],
  exports: [AutomationEgressRoutesService],
})
export class AutomationEgressModule {}
