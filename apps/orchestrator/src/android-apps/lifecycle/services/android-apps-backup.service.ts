import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { setTimeout as delay } from 'node:timers/promises';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import {
  OWNER_OPEN_DEVICE_LIMIT,
  type OwnerOpenDeviceLimitPort,
} from '../../../open-machine-ledger/contracts/owner-open-device-limit.port';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import type {
  AndroidAppsBackupPort,
  BackupDevice,
} from '../../contracts/android-apps-backup.port';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { backupDeviceVolumes } from '../policies/backup-device-volumes';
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

@Injectable()
export class AndroidAppsBackupService implements AndroidAppsBackupPort {
  private readonly timing: BackupTiming;

  constructor(
    private readonly applications: AndroidApplicationsRepository,
    private readonly config: ConfigService,
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly queries: AndroidAppsQueryService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
    @Inject(OWNER_OPEN_DEVICE_LIMIT)
    private readonly limits: OwnerOpenDeviceLimitPort,
    @Optional()
    @Inject(ANDROID_APPS_BACKUP_TIMING)
    timing?: BackupTiming,
  ) {
    this.timing = timing ?? defaultTiming;
  }

  async listDevices(): Promise<BackupDevice[]> {
    const prefix = this.config.getOrThrow<string>('app.docker.resourcePrefix');
    return (await this.applications.findAll())
      .filter(
        (app) =>
          app.status !== AndroidApplicationStatus.Removing &&
          app.status !== AndroidApplicationStatus.Removed,
      )
      .map((app) => ({
        id: app.id,
        name: app.name,
        ownerUserId: app.ownerUserId,
        status: app.status,
        lifecycleStage: app.lifecycleStage,
        containerImage: app.containerImage,
        persistentVolumes: backupDeviceVolumes(app, prefix),
      }));
  }

  async stopAndWait(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    await this.lifecycle.stop(id, { reason: 'backup' });
    const deadline = AbortSignal.timeout(this.timing.stopTimeoutMs);
    const waiting = AbortSignal.any([signal, deadline]);
    for (;;) {
      signal.throwIfAborted();
      if (deadline.aborted)
        throw new Error('The device did not stop in time for the backup.');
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

  async withBackupReservation<T>(id: string, operation: () => Promise<T>) {
    const reservation = await this.transitions.reserveBackup(id);
    try {
      return await operation();
    } finally {
      await this.transitions.discardJob(reservation);
    }
  }

  /** Starts the device again within its owner's open-device limit, as workflow startup does. */
  async start(id: string) {
    const { ownerUserId } = await this.queries.getStored(id);
    const maxOpenApps = await this.limits.openDeviceLimit(ownerUserId);
    await this.lifecycle.startAgain(id, maxOpenApps);
  }
}
