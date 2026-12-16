import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  OpenMachineLedger,
  type OpenMachineCounter,
  type OpenMachineQuotaError,
} from '../../../open-machine-ledger/open-machine-ledger';

type QuotaFeatures = Pick<FeatureFlagsService, 'isEnabled'>;

/** Whether per-owner device and session limits apply. */
export const resourceQuotaEnforced = (features: QuotaFeatures) =>
  features.isEnabled('feature.resource-quota');

/** The `android-apps` counter key in the open-machine ledger. */
const OPEN_DEVICE_COUNTER_KEY = 'android-apps';

/** Managed devices running, provisioning or stopping, plus attached External devices. */
const countOpenDevices: OpenMachineCounter = async (manager, ownerUserId) => {
  const [{ open }] = await manager.query<Array<{ open: number }>>(
    `SELECT
       (SELECT COUNT(*) FROM android_devices WHERE ownerUserId IS ?
          AND (status IN ('running', 'provisioning') OR lifecycleStage = 'stopping'))
       + (SELECT COUNT(*) FROM external_android_devices WHERE ownerUserId = ? AND attemptId IS NOT NULL) AS open`,
    [ownerUserId, ownerUserId],
  );
  return Number(open);
};

/** The conflict for a device start or attachment past the owner's limit. */
export const openDeviceQuotaError: OpenMachineQuotaError = (open, limit) =>
  new ConflictException({
    statusCode: 409,
    code: 'open_app_quota_exceeded',
    message: `Open device limit reached (${open}/${limit}). Disconnect or stop a device before opening another.`,
  });

/** Registers the device counter in the ledger. */
export const registerOpenDeviceCounter = (ledger: OpenMachineLedger) =>
  ledger.register(OPEN_DEVICE_COUNTER_KEY, countOpenDevices);

/** A ledger with only the device counter, for tests that have no other domain. */
export function deviceLedger(features: QuotaFeatures) {
  const ledger = new OpenMachineLedger(features);
  registerOpenDeviceCounter(ledger);
  return ledger;
}

/**
 * Asks a ledger that counts devices only. Production call sites use the shared
 * ledger and `openDeviceQuotaError` so other domains' machines count too; this
 * is the device-only form for tests that have no other domain.
 */
export function assertOpenDeviceSlot(
  manager: EntityManager,
  features: QuotaFeatures,
  ownerUserId: string | null,
  limit?: number,
) {
  return deviceLedger(features).assertOpenMachineSlot(
    manager,
    ownerUserId,
    limit,
    openDeviceQuotaError,
  );
}
