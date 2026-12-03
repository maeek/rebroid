import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export async function assertOpenDeviceSlot(
  manager: EntityManager,
  ownerUserId: string | null,
  limit?: number,
) {
  if (limit === undefined) return;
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
