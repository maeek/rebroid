import { Injectable } from '@nestjs/common';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import type { HealthContribution } from './contracts/health-contribution';
import type { HealthContributionRegistryPort } from './contracts/health-contribution-registry.port';

const RESERVED_KEYS = new Set([
  'orchestrator',
  'docker',
  'runtime',
  'display',
  'firewall',
  'ocr',
]);

/** Domains register optional backend health checks here; diagnostics never imports them. */
@Injectable()
export class HealthContributionRegistry implements HealthContributionRegistryPort {
  private readonly contributions = new Map<string, HealthContribution>();

  constructor(private readonly features: FeatureFlagsService) {}

  /** Returns a function that removes the contribution again. */
  register(contribution: HealthContribution) {
    const { key } = contribution;
    if (RESERVED_KEYS.has(key) || this.contributions.has(key)) {
      throw new Error(`Health contribution key "${key}" is already in use.`);
    }
    this.contributions.set(key, contribution);
    return () => {
      if (this.contributions.get(key) === contribution) {
        this.contributions.delete(key);
      }
    };
  }

  /** Notifies when any feature flag changes, so cached samples can be dropped. */
  onFeatureChange(subscriber: () => void) {
    return this.features.subscribe(subscriber);
  }

  /** Contributions whose feature flag is currently on. */
  enabled(): HealthContribution[] {
    return [...this.contributions.values()].filter((contribution) =>
      this.features.isEnabled(contribution.feature),
    );
  }
}
