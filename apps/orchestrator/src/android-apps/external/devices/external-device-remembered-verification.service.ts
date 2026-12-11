import { Injectable, Optional } from '@nestjs/common';
import { MetricsService } from '../../../metrics/metrics.service';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { ExternalDeviceAttempts } from './external-device-attempts.service';
import type { ExternalDeviceActor } from './external-device-permissions';
import { ExternalDevicePolicyService } from './external-device-policy.service';
import { isTrustedExternalDevice, trustExpiry } from './external-device-trust';
import { ExternalDevicesRepository } from './external-devices.repository';

/**
 * Remembered devices: saves the device-held secret after a person verified an
 * attachment, and verifies later attempts with it. Callers hold the device's
 * operation lock; writes are bound to the current attempt.
 */
@Injectable()
export class ExternalDeviceRememberedVerification {
  // The connection attempt that last tried remembered verification, per device.
  private readonly triedAttempts = new Map<string, string>();

  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly policy: ExternalDevicePolicyService,
    private readonly attempts: ExternalDeviceAttempts,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  /** Whether remembered verification already ran for this attempt. */
  tried(deviceId: string, attemptId: string) {
    return this.triedAttempts.get(deviceId) === attemptId;
  }

  forget(deviceId: string) {
    this.triedAttempts.delete(deviceId);
  }

  reset() {
    this.triedAttempts.clear();
  }

  /** Saves a new device-held secret after a person verified this attachment. */
  async remember(device: ExternalAndroidDevice) {
    const attemptId = device.attemptId;
    if (!attemptId) return device;
    try {
      const { digest } = await this.broker.trust(device.id, attemptId);
      const policy = await this.policy.readTrustPolicy();
      if (!policy.enabled) return device;
      const trustedAt = new Date();
      const trust = {
        trustDigest: digest,
        trustedAt,
        trustExpiresAt: trustExpiry(trustedAt, policy.days),
      };
      if (await this.devices.updateAttempt(device.id, attemptId, trust))
        Object.assign(device, trust);
    } catch {
      // The attachment stays verified; the next connection asks again.
    }
    return device;
  }

  /**
   * Completes verification with the device-held secret when this device is remembered.
   * Each attempt tries once, so a missing or replaced secret falls back to the usual proof.
   */
  async verify(device: ExternalAndroidDevice, actor: ExternalDeviceActor) {
    const { attemptId, state } = device.connection;
    if (
      !attemptId ||
      device.attemptId !== attemptId ||
      (state !== 'awaiting_verification' && state !== 'awaiting_usb_replug') ||
      (!actor.administrator && !actor.canEnroll) ||
      !isTrustedExternalDevice(device) ||
      this.tried(device.id, attemptId) ||
      !(await this.policy.readTrustPolicy()).enabled
    )
      return device;
    this.triedAttempts.set(device.id, attemptId);
    const measure = this.metrics?.beginExternalAttachmentOperation(
      device.transport,
      'verify',
    );
    try {
      const recorded = await this.attempts.record(
        device,
        await this.broker.verifyTrusted(
          device.id,
          attemptId,
          device.trustDigest!,
        ),
      );
      measure?.(recorded.connection.failure ?? recorded.connection.state);
      return recorded;
    } catch {
      measure?.('error');
      return device;
    }
  }
}
