import { NotFoundException } from '@nestjs/common';
import type { AndroidAppsAutomationPort } from '../../android-apps/contracts/android-apps-automation.port';

/** A managed or external device of the account. Throws not found for one of another account. */
export const ownedDevice = async (
  apps: Pick<AndroidAppsAutomationPort, 'get' | 'getAutomationDevice'>,
  ownerUserId: string,
  id: string,
) => {
  const device = await (apps.getAutomationDevice?.(id) ?? apps.get(id));
  if (device.ownerUserId !== ownerUserId)
    throw new NotFoundException(`Device "${id}" was not found.`);
  return device;
};
