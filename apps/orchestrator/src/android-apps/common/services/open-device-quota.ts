import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';

type QuotaFeatures = Pick<FeatureFlagsService, 'isEnabled'>;

/** Whether per-owner device and session limits apply. */
export const resourceQuotaEnforced = (features: QuotaFeatures) =>
  features.isEnabled('feature.resource-quota');

/** Call inside the reservation transaction that admits the device. */
export async function assertOpenDeviceSlot(
  manager: EntityManager,
  features: QuotaFeatures,
  ownerUserId: string | null,
  limit?: number,
) {
  if (limit === undefined || !resourceQuotaEnforced(features)) return;
  const [{ open }] = await manager.query<Array<{ open: number }>>(
    `SELECT
       (SELECT COUNT(*) FROM android_devices WHERE ownerUserId IS ?
          AND (status IN ('running', 'provisioning') OR lifecycleStage = 'stopping'))
       + (SELECT COUNT(*) FROM external_android_devices WHERE ownerUserId = ? AND attemptId IS NOT NULL) AS open`,
    [ownerUserId, ownerUserId],
  );
  if (open >= limit) {
    throw new ConflictException({
      statusCode: 409,
      code: 'open_app_quota_exceeded',
      message: `Open device limit reached (${open}/${limit}). Disconnect or stop a device before opening another.`,
    });
  }
}
