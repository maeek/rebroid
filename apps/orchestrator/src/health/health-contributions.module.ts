import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HEALTH_CONTRIBUTIONS } from './contracts/health-contribution-registry.port';
import { HealthContributionRegistry } from './health-contribution.registry';

/**
 * Import this from a domain module and inject `HEALTH_CONTRIBUTIONS` to
 * register a health contribution. Diagnostics reads the registry class.
 */
@Module({
  imports: [FeatureFlagsModule],
  providers: [
    HealthContributionRegistry,
    { provide: HEALTH_CONTRIBUTIONS, useExisting: HealthContributionRegistry },
  ],
  exports: [HealthContributionRegistry, HEALTH_CONTRIBUTIONS],
})
export class HealthContributionsModule {}
