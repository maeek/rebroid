import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FeatureFlagKey } from './feature-flag.registry';
import { FeatureFlagsService } from './feature-flags.service';

const requiredFeatureMetadata = Symbol('required-feature');
const sharedFeaturesMetadata = Symbol('shared-features');

export const RequiresFeature = (...keys: FeatureFlagKey[]) =>
  SetMetadata(requiredFeatureMetadata, keys);

/**
 * For what several features use: open while at least one of them is on. A
 * handler can still require one of them with `RequiresFeature`.
 */
export const RequiresAnyFeature = (
  ...keys: [FeatureFlagKey, ...FeatureFlagKey[]]
) => SetMetadata(sharedFeaturesMetadata, keys);

@Injectable()
export class FeatureFlagsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly features: FeatureFlagsService,
  ) {}

  canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    const keys = this.reflector.getAllAndOverride<FeatureFlagKey[]>(
      requiredFeatureMetadata,
      targets,
    );
    const shared = this.reflector.getAllAndOverride<FeatureFlagKey[]>(
      sharedFeaturesMetadata,
      targets,
    );
    if (shared && !shared.some((key) => this.features.isEnabled(key))) {
      this.features.assertEnabled(shared[0]);
    }
    for (const key of keys ?? []) this.features.assertEnabled(key);
    return true;
  }
}
