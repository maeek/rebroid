import type { AndroidDeviceFailure } from '@rebroid/core/contracts/android-devices';

/**
 * Why a managed device stopped making progress. The code is set where the
 * failure is caught, never derived from message text afterwards.
 */
export type ApplicationFailureCode = AndroidDeviceFailure['code'];

/** The operation that was running when the failure happened. */
export type ApplicationFailureOperation = AndroidDeviceFailure['operation'];
