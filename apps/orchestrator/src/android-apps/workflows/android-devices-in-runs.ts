import { Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { AndroidApplicationsRepository } from '../persistence/android-applications.repository';

/**
 * The managed devices that workflow runs use. A run counts as use, like a
 * viewer does: the device is not stopped as unused during it, and its idle time
 * starts again when the run ends.
 */
@Injectable()
export class AndroidDevicesInRuns {
  private readonly logger = new Logger(AndroidDevicesInRuns.name);
  /** How many runs hold each device. A canceled run can let go after the next one took it. */
  private readonly holds = new Map<string, number>();

  constructor(private readonly devices: AndroidApplicationsRepository) {}

  has(id: string) {
    return this.holds.has(id);
  }

  /** Holds the device until the returned function is called. Calling it again does nothing. */
  async hold(id: string, ownerUserId: string): Promise<() => Promise<void>> {
    this.holds.set(id, (this.holds.get(id) ?? 0) + 1);
    // Also stops an idle stop that has already picked this device.
    await this.noteUse(id, ownerUserId);
    let isHeld = true;
    return async () => {
      if (!isHeld) return;
      isHeld = false;
      await this.noteUse(id, ownerUserId);
      const left = (this.holds.get(id) ?? 1) - 1;
      if (left > 0) this.holds.set(id, left);
      else this.holds.delete(id);
    };
  }

  private async noteUse(id: string, ownerUserId: string) {
    try {
      await this.devices.noteUse(id, ownerUserId, new Date());
    } catch (error) {
      this.logger.warn(
        `Could not note that device ${id} is used by a workflow: ${getErrorMessage(error)}`,
      );
    }
  }
}
