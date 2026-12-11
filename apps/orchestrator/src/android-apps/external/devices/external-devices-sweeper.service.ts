import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  EXTERNAL_DEVICE_SETTINGS,
  type ExternalDeviceSettings,
} from '../../../settings/contracts/settings-ports';
import { resourceQuotaEnforced } from '../../common/services/open-device-quota';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import {
  disconnected,
  ExternalDeviceAttempts,
} from './external-device-attempts.service';
import { ExternalDeviceOperationLock } from './external-device-operation-lock';
import { ExternalDevicePolicyService } from './external-device-policy.service';
import { ExternalDevicesRepository } from './external-devices.repository';

/** Seconds a ready attachment may stay idle; Infinity means no limit. */
type SessionTimeout = (device: ExternalAndroidDevice) => number;

const sweepBatchSize = 8;

/**
 * Observes every held attempt on a schedule, and retires attempts when the feature is
 * off, an attachment idles past its inactivity or session limit, or the device went offline.
 */
@Injectable()
export class ExternalDevicesSweeper implements OnModuleInit {
  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly policy: ExternalDevicePolicyService,
    private readonly attempts: ExternalDeviceAttempts,
    private readonly lock: ExternalDeviceOperationLock,
    private readonly features: FeatureFlagsService,
    @Inject(EXTERNAL_DEVICE_SETTINGS)
    private readonly settings: ExternalDeviceSettings,
  ) {}

  /** A restarted orchestrator cannot vouch for earlier verification. */
  async onModuleInit() {
    for (const device of await this.devices.findActive()) {
      await this.devices.updateAttempt(device.id, device.attemptId!, {
        connection: {
          ...disconnected(device.connection),
          state: 'offline',
          failure: 'verification_required',
          observedAt: new Date().toISOString(),
        },
      });
    }
  }

  @Cron('*/5 * * * * *', {
    name: 'external-adb-observations',
    waitForCompletion: true,
  })
  async synchronize() {
    const devices = await this.devices.findActive();
    if (!devices.length) return;
    const timeoutFor = await this.sessionTimeouts();
    const activity = await this.viewerActivity(devices, timeoutFor);
    for (let offset = 0; offset < devices.length; offset += sweepBatchSize) {
      await Promise.all(
        devices
          .slice(offset, offset + sweepBatchSize)
          .map((device) => this.sweep(device.id, timeoutFor, activity)),
      );
    }
  }

  private async sessionTimeouts(): Promise<SessionTimeout> {
    const inactivity = (await this.settings.getSettings())
      .defaultInactivityTimeoutSeconds;
    const quotaEnabled = resourceQuotaEnforced(this.features);
    return (device) =>
      Math.min(
        inactivity > 0 ? inactivity : Infinity,
        quotaEnabled ? (device.maxSessionSeconds ?? Infinity) : Infinity,
      );
  }

  /** The latest viewer activity per attachment, read only when some limit applies. */
  private async viewerActivity(
    devices: ExternalAndroidDevice[],
    timeoutFor: SessionTimeout,
  ) {
    const activity = new Map<string, number>();
    if (
      !devices.some(
        (device) =>
          device.connection.state === 'ready' &&
          Number.isFinite(timeoutFor(device)),
      )
    )
      return activity;
    const viewers = await this.broker
      .listViewers()
      .catch(() => ({ items: [] }));
    for (const viewer of viewers.items) {
      if (!viewer.runtimeId) continue;
      const previous = activity.get(viewer.runtimeId) ?? 0;
      activity.set(
        viewer.runtimeId,
        Math.max(previous, Date.parse(viewer.lastActivityAt)),
      );
    }
    return activity;
  }

  private async sweep(
    id: string,
    timeoutFor: SessionTimeout,
    activity: Map<string, number>,
  ) {
    // A device another operation holds is observed on the next run.
    if (this.lock.isHeld(id)) return;
    await this.lock.run(id, async () => {
      const current = await this.devices.findById(id);
      if (!current?.attemptId) return;
      if (!this.policy.isEnabled()) {
        await this.attempts.invalidate(current, 'verification_required');
        return;
      }
      if (idledPastLimit(current, timeoutFor(current), activity)) {
        await this.attempts.invalidate(current, 'attempt_expired');
        return;
      }
      if (current.connection.state === 'offline')
        await this.attempts.invalidate(current);
      else await this.attempts.observe(current);
    });
  }
}

function idledPastLimit(
  device: ExternalAndroidDevice,
  timeout: number,
  activity: Map<string, number>,
) {
  const { state, attachmentId } = device.connection;
  if (!Number.isFinite(timeout) || state !== 'ready' || !attachmentId)
    return false;
  const lastActivity = Math.max(
    device.lastActivityAt?.getTime() ?? 0,
    activity.get(attachmentId) ?? 0,
  );
  return Boolean(lastActivity) && Date.now() - lastActivity >= timeout * 1_000;
}
