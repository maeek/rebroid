import { ForbiddenException } from '@nestjs/common';

export interface ExternalDeviceActor {
  userId: string;
  administrator: boolean;
  canEnroll?: boolean;
  canUse?: boolean;
}

export function requireEnrollment(actor: ExternalDeviceActor) {
  if (!actor.administrator && !actor.canEnroll)
    throw new ForbiddenException(
      'External device enrollment permission is required.',
    );
}

export function requireUse(actor: ExternalDeviceActor) {
  if (!actor.administrator && !actor.canUse)
    throw new ForbiddenException('External device use permission is required.');
}

export function requireUsbAdministrator(actor: ExternalDeviceActor) {
  if (!actor.administrator)
    throw new ForbiddenException('Only administrators can enroll USB devices.');
}

export function requireAdministrator(actor: ExternalDeviceActor) {
  if (!actor.administrator)
    throw new ForbiddenException('Platform administrator required.');
}
