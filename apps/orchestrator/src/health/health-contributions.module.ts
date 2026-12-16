import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HealthContributionRegistry } from './health-contribution.registry';

/** Import this from a domain module to register a health contribution. */
@Module({
  imports: [FeatureFlagsModule],
  providers: [HealthContributionRegistry],
  exports: [HealthContributionRegistry],
})
export class HealthContributionsModule {}
