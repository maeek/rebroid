import { HttpException, type Logger } from '@nestjs/common';
import type { AndroidAppsBackupPort } from '../../android-apps/contracts/android-apps-backup.port';
import { getErrorMessage } from '../../common/error-message';

/** A device that was stopped for a backup or a restore and could not start again. */
export interface DeviceNotRestarted {
  deviceId: string;
  name: string;
  message: string;
}

/**
 * Starts the devices `after` stopped, each within its owner's open-device
 * limit, and returns those it could not start.
 */
export async function startDevicesAgain(
  devices: Pick<AndroidAppsBackupPort, 'start'>,
  stopped: ReadonlyArray<{ id: string; name: string }>,
  after: 'a backup' | 'an abandoned restore',
  logger: Pick<Logger, 'warn'>,
): Promise<DeviceNotRestarted[]> {
  const notRestarted: DeviceNotRestarted[] = [];
  for (const { id, name } of stopped) {
    try {
      await devices.start(id);
    } catch (error) {
      logger.warn(
        `Could not start ${id} again after ${after}: ${getErrorMessage(error)}`,
      );
      notRestarted.push({
        deviceId: id,
        name,
        // Only refusals meant for people; raw runtime failures stay in the log.
        message:
          error instanceof HttpException
            ? getErrorMessage(error)
            : 'The device could not be started. Check the orchestrator log for details.',
      });
    }
  }
  return notRestarted;
}
