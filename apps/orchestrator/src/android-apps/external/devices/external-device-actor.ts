import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExternalDeviceActor } from './external-device-permissions';

// The web BFF sets these headers after it authorizes the account; the shared-secret guard
// already admitted the caller.
export type ExternalDeviceActorHeaders = Record<
  string,
  string | string[] | undefined
>;

const accountId = (value: unknown, message: string) => {
  if (typeof value !== 'string' || !value || value.length > 200)
    throw new UnauthorizedException(message);
  return value;
};

export const externalDeviceActor = (
  headers: ExternalDeviceActorHeaders,
): ExternalDeviceActor => ({
  userId: accountId(
    headers['x-rebroid-device-user'],
    'External device account required.',
  ),
  administrator: headers['x-rebroid-device-admin'] === 'true',
  canEnroll: headers['x-rebroid-device-enroll'] === 'true',
  canUse: headers['x-rebroid-device-use'] === 'true',
});

/** The account that may use a device's viewer; it needs the use permission. */
export const externalDeviceUser = (userId?: string, canUse?: string) => {
  const id = accountId(userId, 'External device owner required.');
  if (canUse !== 'true')
    throw new ForbiddenException('External device use permission is required.');
  return id;
};
