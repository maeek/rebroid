import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { OwnerOpenDeviceLimitPort } from '../../open-machine-ledger/contracts/owner-open-device-limit.port';

/**
 * The open-machine limit for a start that no request brought a limit for. A
 * machine without an owner does not count, and with `feature.resource-quota`
 * off the ledger counts nothing, so the web app is not asked.
 */
export const startLimitOf = async (
  features: Pick<FeatureFlagsService, 'isEnabled'>,
  limits: OwnerOpenDeviceLimitPort,
  ownerUserId: string | null,
): Promise<number | undefined> =>
  features.isEnabled('feature.resource-quota')
    ? limits.openDeviceLimit(ownerUserId)
    : undefined;
