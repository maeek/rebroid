import { ConflictException, Injectable, Optional } from '@nestjs/common';
import type { ExternalDeviceConnection } from '@rebroid/android-application-core/android-device';
import { MetricsService } from '../../../metrics/metrics.service';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { ExternalDevicesRepository } from './external-devices.repository';

/** A connection without an attempt, keeping what the device last reported. */
export const disconnected = (
  previous?: ExternalDeviceConnection,
): ExternalDeviceConnection => ({
  ...(previous?.displaySize && { displaySize: previous.displaySize }),
  ...(previous?.profile && { profile: previous.profile }),
  attemptId: null,
  attachmentId: null,
  state: 'disconnected',
  failure: null,
  observedAt: null,
});

/**
 * Records broker observations for the attempt that holds a device, and retires attempts.
 * Callers hold the device's operation lock.
 */
@Injectable()
export class ExternalDeviceAttempts {
  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async observe(device: ExternalAndroidDevice) {
    if (!device.attemptId || device.connection.state === 'offline')
      return device;
    try {
      return await this.record(
        device,
        await this.broker.inspect(device.id, device.attemptId),
      );
    } catch {
      return this.invalidate(device);
    }
  }

  async record(
    device: ExternalAndroidDevice,
    connection: ExternalDeviceConnection,
  ) {
    const attemptId = device.attemptId;
    if (
      !attemptId ||
      connection.attemptId !== attemptId ||
      (connection.state === 'ready') !== Boolean(connection.attachmentId)
    ) {
      throw new ConflictException('Device connection changed.');
    }
    if (connection.state === 'offline') {
      return this.invalidate(
        device,
        connection.failure ?? 'transport_unavailable',
      );
    }
    connection = withLastReported(device, connection);
    const changed = await this.devices.updateAttempt(device.id, attemptId, {
      connection,
      ...(connection.state === 'ready' &&
        device.connection.state !== 'ready' && {
          lastActivityAt: new Date(),
        }),
    });
    if (!changed) throw new ConflictException('Device connection changed.');
    return Object.assign(device, { connection });
  }

  async invalidate(
    device: ExternalAndroidDevice,
    failure: ExternalDeviceConnection['failure'] = 'broker_unavailable',
  ) {
    if (!device.attemptId) return device;
    const connection: ExternalDeviceConnection = {
      ...disconnected(device.connection),
      state: 'offline',
      failure,
      observedAt: new Date().toISOString(),
    };
    await this.devices.updateAttempt(device.id, device.attemptId, {
      connection,
    });
    Object.assign(device, { connection });
    try {
      await this.detach(device);
    } catch {
      // Keep the attempt for the next reconciliation when the broker returns.
    }
    return device;
  }

  async detach(device: ExternalAndroidDevice) {
    const attemptId = device.attemptId;
    if (!attemptId) return;
    const connection: ExternalDeviceConnection = {
      ...disconnected(device.connection),
      state: 'offline',
      failure: device.connection.failure ?? 'verification_required',
      observedAt: new Date().toISOString(),
    };
    await this.devices.updateAttempt(device.id, attemptId, { connection });
    Object.assign(device, { connection });
    const measure = this.metrics?.beginExternalAttachmentOperation(
      device.transport,
      'detach',
    );
    try {
      await this.broker.detach(device.id, attemptId);
      await this.devices.updateAttempt(device.id, attemptId, {
        attemptId: null,
      });
      measure?.('disconnected');
    } catch (error) {
      measure?.('error');
      throw error;
    }
    device.attemptId = null;
  }
}

// Keep what the device last reported, so it can be described while offline.
function withLastReported(
  device: ExternalAndroidDevice,
  connection: ExternalDeviceConnection,
): ExternalDeviceConnection {
  const displaySize =
    (connection.state === 'ready' && connection.displaySize) ||
    device.connection.displaySize;
  const profile =
    (connection.state === 'ready' && connection.profile) ||
    device.connection.profile;
  return {
    ...connection,
    displaySize,
    ...(profile && { profile }),
  };
}
