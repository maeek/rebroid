import { Inject, Injectable, Optional } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import {
  OWNER_OPEN_DEVICE_LIMIT,
  type OwnerOpenDeviceLimitPort,
} from '../../../open-machine-ledger/contracts/owner-open-device-limit.port';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import type { AndroidAppsBackupPort } from '../../contracts/android-apps-backup.port';
import type {
  RestoreMachine,
  RestoreMachines,
} from '../../../restore-machines/contracts/restore-machines.port';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { AndroidAppsLifecycleService } from './android-apps-lifecycle.service';

const ANDROID_APPS_BACKUP_TIMING = Symbol('ANDROID_APPS_BACKUP_TIMING');

interface BackupTiming {
  pollIntervalMs: number;
  stopTimeoutMs: number;
}

const defaultTiming: BackupTiming = {
  pollIntervalMs: 500,
  stopTimeoutMs: 10 * 60_000,
};

/** The managed devices as backups and restores see them. */
@Injectable()
export class AndroidAppsBackupService
  implements AndroidAppsBackupPort, RestoreMachines
{
  readonly kind = 'android';
  private readonly timing: BackupTiming;

  constructor(
    private readonly applications: AndroidApplicationsRepository,
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly queries: AndroidAppsQueryService,
    @Inject(OWNER_OPEN_DEVICE_LIMIT)
    private readonly limits: OwnerOpenDeviceLimitPort,
    @Optional()
    @Inject(ANDROID_APPS_BACKUP_TIMING)
    timing?: BackupTiming,
  ) {
    this.timing = timing ?? defaultTiming;
  }

  /** The managed devices that are not being removed. */
  async list(): Promise<RestoreMachine[]> {
    return (await this.applications.findAll())
      .filter(
        ({ status }) =>
          status !== AndroidApplicationStatus.Removing &&
          status !== AndroidApplicationStatus.Removed,
      )
      .map(({ id, name, status, lifecycleStage }) => ({
        id,
        name,
        running:
          status !== AndroidApplicationStatus.Stopped ||
          lifecycleStage !== AndroidApplicationLifecycleStage.Stopped,
        losesFiles: false,
      }));
  }

  async stopAndWait(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    await this.lifecycle.stop(id, { reason: 'restore' });
    const deadline = AbortSignal.timeout(this.timing.stopTimeoutMs);
    const waiting = AbortSignal.any([signal, deadline]);
    for (;;) {
      signal.throwIfAborted();
      if (deadline.aborted) throw new Error('The device did not stop in time.');
      const app = await this.queries.getStored(id);
      if (
        app.status === AndroidApplicationStatus.Stopped &&
        app.lifecycleStage === AndroidApplicationLifecycleStage.Stopped
      )
        return;
      if (
        app.status === AndroidApplicationStatus.Error ||
        app.lifecycleStage === AndroidApplicationLifecycleStage.Error ||
        app.status === AndroidApplicationStatus.Removing ||
        app.status === AndroidApplicationStatus.Removed
      )
        throw new Error(app.statusMessage || 'The device did not stop.');
      await delay(this.timing.pollIntervalMs, undefined, {
        signal: waiting,
      }).catch(() => undefined);
    }
  }

  /** Starts the device again within its owner's open-device limit, as workflow startup does. */
  async start(id: string) {
    const { ownerUserId } = await this.queries.getStored(id);
    const maxOpenApps = await this.limits.openDeviceLimit(ownerUserId);
    await this.lifecycle.startAgain(id, maxOpenApps);
  }
}
