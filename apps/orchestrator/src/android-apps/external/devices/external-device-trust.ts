import type { ExternalAndroidDevice } from './external-android-device.entity';

const dayMs = 86_400_000;

/** When a verification remembered at `trustedAt` ends. `null` days never expire. */
export const trustExpiry = (trustedAt: Date, days: number | null) =>
  days === null ? null : new Date(trustedAt.getTime() + days * dayMs);

/** Whether the device has a remembered verification that has not expired. */
export const isTrustedExternalDevice = (
  device: Pick<ExternalAndroidDevice, 'trustDigest' | 'trustExpiresAt'>,
  now = Date.now(),
) =>
  Boolean(device.trustDigest) &&
  (!device.trustExpiresAt || device.trustExpiresAt.getTime() > now);

/** Column values of a device without a remembered verification. */
export const forgottenTrust = {
  trustDigest: null,
  trustedAt: null,
  trustExpiresAt: null,
  unattendedConnect: false,
} as const;
