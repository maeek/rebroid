import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ExternalDeviceConnection } from '@rebroid/core/android/android-device';
import { setTimeout } from 'node:timers/promises';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import {
  disconnected,
  ExternalDeviceAttempts,
} from './external-device-attempts.service';
import { ExternalDeviceOperationLock } from './external-device-operation-lock';
import type { ExternalDeviceActor } from './external-device-permissions';
import { ExternalDevicePolicyService } from './external-device-policy.service';
import { ExternalDeviceRememberedVerification } from './external-device-remembered-verification.service';
import { isTrustedExternalDevice } from './external-device-trust';
import { ExternalDevicesRepository } from './external-devices.repository';

// How long a workflow waits for a remembered device to connect and verify itself.
const unattendedConnectMs = 45_000;
const waitingForPerson = new Set<ExternalDeviceConnection['state']>([
  'awaiting_android_approval',
  'awaiting_verification',
  'awaiting_usb_replug',
]);

const unattendedUnavailable = () =>
  new ConflictException({
    code: 'external_adb_attachment_changed',
    message:
      'The external device was offline. Connect it before the run, or remember it and let workflows connect it.',
  });

const unattendedFailed = () =>
  new ConflictException({
    code: 'external_adb_attachment_changed',
    message:
      'The external device could not connect and verify itself. Connect it from its Connection page to check it.',
  });

/** The owner acting through a workflow, with enrollment and use already authorized. */
const workflowActor = (ownerUserId: string): ExternalDeviceActor => ({
  userId: ownerUserId,
  administrator: false,
  canEnroll: true,
  canUse: true,
});

/**
 * Connects remembered devices for workflows that run without a person present,
 * and releases the attachments those workflows made.
 */
@Injectable()
export class ExternalDeviceUnattendedConnect {
  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly policy: ExternalDevicePolicyService,
    private readonly attempts: ExternalDeviceAttempts,
    private readonly lock: ExternalDeviceOperationLock,
    private readonly registrations: ExternalAndroidDevicesService,
    private readonly remembered: ExternalDeviceRememberedVerification,
  ) {}

  /** Whether workflows may connect this device without a person present. */
  async allowsUnattendedConnect(device: ExternalAndroidDevice) {
    return (
      device.unattendedConnect &&
      isTrustedExternalDevice(device) &&
      this.policy.isEnabled() &&
      (await this.policy.readTrustPolicy()).enabled
    );
  }

  /**
   * Connects a remembered device for a workflow that runs without a person present.
   * The caller authorizes the owner first; this binds the owner's open-device limit and
   * the device-held secret. `connected` says whether this call made the attachment.
   */
  async connectUnattended(
    id: string,
    ownerUserId: string,
    limits: { maxOpenDevices?: number; maxSessionSeconds?: number },
    signal?: AbortSignal,
  ) {
    this.policy.assertEnabled();
    const device = await this.devices.findById(id);
    if (!device || device.ownerUserId !== ownerUserId)
      throw new NotFoundException('External device not found.');
    if (!(await this.allowsUnattendedConnect(device)))
      throw unattendedUnavailable();
    const { state, attachmentId } = device.connection;
    if (state === 'ready' && attachmentId)
      return { attachmentId, connected: false };
    if (device.attemptId && state !== 'offline')
      throw new ConflictException({
        code: 'external_adb_attachment_changed',
        message:
          'The external device is already connecting. Try again when it is connected.',
      });
    const actor = workflowActor(ownerUserId);
    const started = await this.registrations.connect(
      id,
      actor,
      limits.maxOpenDevices,
      limits.maxSessionSeconds,
    );
    const attemptId = started.attemptId;
    try {
      const ready = await this.awaitReady(started, actor, signal);
      return { attachmentId: ready, connected: true };
    } catch (error) {
      if (attemptId)
        await this.releaseAttempt(id, attemptId).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Disconnects an attachment a workflow connected, unless someone opened its live screen.
   * Inactivity and session limits still end attachments that stay open.
   */
  async releaseUnattended(id: string, attachmentId: string) {
    const device = await this.devices.findById(id);
    if (!device?.attemptId || device.connection.attachmentId !== attachmentId)
      return;
    const viewers = await this.broker.listViewers().catch(() => null);
    if (
      viewers?.items.some(
        (viewer) =>
          viewer.runtimeId === attachmentId &&
          (viewer.status === 'created' || viewer.status === 'active'),
      )
    )
      return;
    await this.releaseAttempt(id, device.attemptId);
  }

  /** Polls the attempt a workflow started until it is ready, or fails once nobody can finish it. */
  private async awaitReady(
    current: ExternalAndroidDevice,
    actor: ExternalDeviceActor,
    signal?: AbortSignal,
  ) {
    const { id, attemptId } = current;
    const deadline = Date.now() + unattendedConnectMs;
    while (
      current.connection.state !== 'ready' ||
      !current.connection.attachmentId
    ) {
      if (
        !attemptId ||
        current.attemptId !== attemptId ||
        this.settled(current, attemptId) ||
        Date.now() >= deadline
      )
        throw unattendedFailed();
      await setTimeout(1_000, undefined, { signal });
      current = await this.registrations
        .refresh(id, actor)
        .catch(() => current);
    }
    return current.connection.attachmentId;
  }

  private settled(device: ExternalAndroidDevice, attemptId: string) {
    const { state } = device.connection;
    return (
      state === 'offline' ||
      state === 'disconnected' ||
      // Remembered verification runs once per attempt; nobody is here to finish it.
      (this.remembered.tried(device.id, attemptId) &&
        waitingForPerson.has(state)) ||
      state === 'awaiting_android_approval'
    );
  }

  private async releaseAttempt(id: string, attemptId: string) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.lock.run(id, async () => {
          const device = await this.devices.findById(id);
          if (!device || device.attemptId !== attemptId) return;
          await this.attempts.detach(device);
          await this.devices.updateDetached(device, {
            connection: {
              ...disconnected(device.connection),
              observedAt: new Date().toISOString(),
            },
          });
        });
      } catch (error) {
        // Another connection operation holds the device; let it finish first.
        if (!this.lock.isHeld(id) || attempt >= 20) throw error;
        await setTimeout(250);
      }
    }
  }
}
