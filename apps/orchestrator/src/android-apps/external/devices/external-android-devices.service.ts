import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type ExternalDeviceConnection,
  type ExternalDeviceTrustPolicy,
  type ExternalWirelessPairing,
  type ExternalDeviceVerificationProof,
} from '@rebroid/android-application-core/android-device';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { EntityManager } from 'typeorm';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { MetricsService } from '../../../metrics/metrics.service';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import {
  forgottenTrust,
  isTrustedExternalDevice,
  trustExpiry,
} from './external-device-trust';
import type {
  ExternalDeviceAvailabilityDto,
  ExternalDeviceTcpCheckDto,
} from './external-android-device.dto';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { assertOpenDeviceSlot } from '../../common/services/open-device-quota';
import type { ExternalAttachmentReservationPort } from '../../contracts/external-attachment-reservation.port';
import {
  disconnected,
  ExternalDeviceAttempts,
} from './external-device-attempts.service';
import { ExternalDeviceOperationLock } from './external-device-operation-lock';
import {
  requireEnrollment,
  requireUsbAdministrator,
  requireUse,
  type ExternalDeviceActor,
} from './external-device-permissions';
import { ExternalDevicePolicyService } from './external-device-policy.service';
import { ExternalDevicesRepository } from './external-devices.repository';

export type { ExternalDeviceActor } from './external-device-permissions';

type RegisterExternalDevice = { name: string } & (
  | { transport: 'tcp'; endpoint: string }
  | { transport: 'usb'; candidateId: string }
);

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

const endpointForbidden = () =>
  new BadRequestException({
    code: 'external_adb_endpoint_forbidden',
    message: 'Select an approved TCP endpoint.',
  });

/** Maps a selector already claimed by another device to a conflict. */
const rethrowAlreadyRegistered = (error: unknown): never => {
  if (
    error instanceof Error &&
    'code' in error &&
    error.code === 'SQLITE_CONSTRAINT_UNIQUE'
  )
    throw new ConflictException({
      code: 'external_adb_already_registered',
      message: 'This device is already registered.',
    });
  throw error;
};

/**
 * Enrollment, connection and remembered verification of external devices. Connection
 * operations hold the device's operation lock, and writes are bound to the current attempt.
 */
@Injectable()
export class ExternalAndroidDevicesService implements ExternalAttachmentReservationPort {
  // The connection attempt that last tried remembered verification, per device.
  private readonly trustAttempts = new Map<string, string>();

  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly policy: ExternalDevicePolicyService,
    private readonly attempts: ExternalDeviceAttempts,
    private readonly lock: ExternalDeviceOperationLock,
    private readonly features: FeatureFlagsService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async availability(): Promise<ExternalDeviceAvailabilityDto> {
    if (!this.broker.enabled)
      return { enabled: false, status: 'not_configured' };
    if (!this.policy.isEnabled())
      return { enabled: false, status: 'feature_disabled' };
    try {
      const signal = AbortSignal.timeout(1500);
      const [readiness] = await Promise.all([
        this.broker.checkReadiness(signal),
        this.broker.synchronizeViewerFeatures(signal),
      ]);
      if (!this.policy.isEnabled())
        return { enabled: false, status: 'feature_disabled' };
      return {
        enabled: true,
        status: 'available',
        usb: readiness.externalAdb.usb,
        rememberDevices: (await this.policy.readTrustPolicy()).enabled,
      };
    } catch {
      return { enabled: false, status: 'broker_unavailable' };
    }
  }

  assertEnabled() {
    this.policy.assertEnabled();
  }

  list(actor: ExternalDeviceActor) {
    return this.devices.findVisible(actor.userId, actor.administrator);
  }

  readOwnedAttachmentId(
    transaction: EntityManager,
    deviceId: string,
    ownerUserId: string,
  ) {
    return this.devices.readOwnedAttachmentId(
      transaction,
      deviceId,
      ownerUserId,
    );
  }

  async get(id: string, actor: ExternalDeviceActor) {
    const device = await this.devices.findById(id);
    if (
      !device ||
      (!actor.administrator &&
        (device.transport === 'usb' || actor.userId !== device.ownerUserId))
    ) {
      throw new NotFoundException('External device not found.');
    }
    return device;
  }

  async candidates(actor: ExternalDeviceActor) {
    requireEnrollment(actor);
    requireUsbAdministrator(actor);
    this.policy.assertEnabled();
    await this.broker.synchronizeViewerFeatures();
    return this.broker.listCandidates();
  }

  async pairWireless(
    input: ExternalWirelessPairing,
    actor: ExternalDeviceActor,
  ) {
    requireEnrollment(actor);
    requireUse(actor);
    this.policy.assertEnabled();
    await this.broker.synchronizeViewerFeatures();
    return this.broker.pairWireless(input);
  }

  async checkTcpEndpoint(
    endpoint: string,
    actor: ExternalDeviceActor,
  ): Promise<ExternalDeviceTcpCheckDto> {
    requireEnrollment(actor);
    this.policy.assertEnabled();
    if (!(await this.policy.isApprovedTcpEndpoint(endpoint)))
      return { status: 'not_allowed' };

    const signal = AbortSignal.timeout(4_000);
    try {
      await this.broker.synchronizeViewerFeatures(signal);
      return await this.broker.checkTcpEndpoint(endpoint, signal);
    } catch (error) {
      if (signal.aborted)
        throw new ServiceUnavailableException(
          'The ADB broker did not respond.',
        );
      throw error;
    }
  }

  async register(input: RegisterExternalDevice, actor: ExternalDeviceActor) {
    requireEnrollment(actor);
    this.policy.assertEnabled();
    let selector: string;
    if (input.transport === 'usb') {
      requireUsbAdministrator(actor);
      await this.broker.synchronizeViewerFeatures();
      selector = (await this.broker.resolveCandidate(input.candidateId))
        .selector;
    } else {
      selector = input.endpoint;
      if (!(await this.policy.isApprovedTcpEndpoint(selector)))
        throw endpointForbidden();
    }
    const device = this.devices.create({
      id: randomUUID(),
      ownerUserId: actor.userId,
      name: input.name,
      transport: input.transport,
      selector,
      attemptId: null,
      connection: disconnected(),
    });
    await this.devices.insert(device).catch(rethrowAlreadyRegistered);
    return this.devices.findByIdOrFail(device.id);
  }

  readTcpPolicy() {
    return this.policy.readTcpPolicy();
  }

  updateTcpPolicy(revision: number, endpoints: string[]) {
    return this.policy.updateTcpPolicy(revision, endpoints);
  }

  readTrustPolicy() {
    return this.policy.readTrustPolicy();
  }

  async updateTrustPolicy(policy: ExternalDeviceTrustPolicy) {
    const saved = await this.policy.updateTrustPolicy(policy);
    if (!saved.enabled) this.trustAttempts.clear();
    return saved;
  }

  connect(
    id: string,
    actor: ExternalDeviceActor,
    maxOpenDevices?: number,
    maxSessionSeconds?: number,
    endpoint?: string,
  ) {
    return this.lock.run(id, async () => {
      requireUse(actor);
      const device = await this.getForConnection(id, actor);
      this.policy.assertEnabled();
      if (endpoint !== undefined) this.assertCanChangeEndpoint(device, actor);
      const selector = endpoint ?? device.selector;
      await this.broker.synchronizeViewerFeatures();
      if (device.attemptId && device.connection.state !== 'offline')
        return this.attempts.observe(device);
      if (
        device.transport === 'tcp' &&
        !(await this.policy.isApprovedTcpEndpoint(selector))
      )
        throw endpointForbidden();
      if (device.attemptId) await this.attempts.detach(device);
      const attemptId = await this.reserveAttempt(device, selector, {
        maxOpenDevices,
        maxSessionSeconds,
      });
      const recorded = await this.requestAttachment(device, attemptId);
      if (!recorded) return this.attempts.invalidate(device);
      return this.verifyRemembered(recorded, actor);
    });
  }

  recordAttachmentActivity(id: string, attachmentId: string) {
    return this.devices.recordAttachmentActivity(id, attachmentId);
  }

  refresh(id: string, actor: ExternalDeviceActor) {
    return this.lock.run(id, async () => {
      if (!actor.canEnroll) requireUse(actor);
      const device = await this.getForConnection(id, actor);
      if (!this.policy.isEnabled()) return device;
      return this.verifyRemembered(await this.attempts.observe(device), actor);
    });
  }

  async instructions(
    id: string,
    attemptId: string,
    actor: ExternalDeviceActor,
  ) {
    requireEnrollment(actor);
    this.policy.assertEnabled();
    const device = await this.getForConnection(id, actor);
    requireAttempt(device, attemptId);
    return this.broker.instructions(id, attemptId);
  }

  verify(
    id: string,
    attemptId: string,
    proof: ExternalDeviceVerificationProof,
    actor: ExternalDeviceActor,
    code?: string,
  ) {
    requireEnrollment(actor);
    return this.lock.run(id, async () => {
      this.policy.assertEnabled();
      const device = await this.getForConnection(id, actor);
      requireAttempt(device, attemptId);
      const measure = this.metrics?.beginExternalAttachmentOperation(
        device.transport,
        'verify',
      );
      let recorded: ExternalAndroidDevice;
      try {
        recorded = await this.attempts.record(
          device,
          await this.broker.verify(id, attemptId, proof, code),
        );
        measure?.(recorded.connection.failure ?? recorded.connection.state);
      } catch (error) {
        measure?.('error');
        throw error;
      }
      return recorded;
    });
  }

  /**
   * Remembers the device behind the current verified attachment, so later connections
   * skip verification. The owner may also let workflows connect it in the same step.
   */
  async rememberAttachment(
    id: string,
    attachmentId: string,
    actor: ExternalDeviceActor,
    unattendedConnect = false,
  ) {
    requireEnrollment(actor);
    if (unattendedConnect) requireUse(actor);
    return await this.lock.run(id, async () => {
      this.policy.assertEnabled();
      const device = await this.getForConnection(id, actor);
      if (
        device.connection.state !== 'ready' ||
        device.connection.attachmentId !== attachmentId ||
        !device.attemptId
      )
        throw new ConflictException({
          code: 'external_adb_attachment_changed',
          message: 'The verified connection changed. Connect the device again.',
        });
      if (unattendedConnect && device.ownerUserId !== actor.userId)
        throw new ForbiddenException(
          'Only the owner can let workflows connect this device.',
        );
      if (!(await this.policy.readTrustPolicy()).enabled)
        throw new ForbiddenException({
          code: 'external_device_trust_disabled',
          message: 'Remembered devices are turned off.',
        });
      const remembered = await this.remember(device);
      if (unattendedConnect && isTrustedExternalDevice(remembered)) {
        await this.devices.setUnattendedConnect(id, true);
        remembered.unattendedConnect = true;
      }
      return remembered;
    });
  }

  /** Whether workflows may connect this device without a person present. */
  async allowsUnattendedConnect(device: ExternalAndroidDevice) {
    return (
      device.unattendedConnect &&
      isTrustedExternalDevice(device) &&
      this.policy.isEnabled() &&
      (await this.policy.readTrustPolicy()).enabled
    );
  }

  async setUnattendedConnect(
    id: string,
    actor: ExternalDeviceActor,
    enabled: boolean,
  ) {
    requireEnrollment(actor);
    requireUse(actor);
    return await this.lock.run(id, async () => {
      this.policy.assertEnabled();
      const device = await this.get(id, actor);
      if (device.ownerUserId !== actor.userId)
        throw new ForbiddenException(
          'Only the owner can let workflows connect this device.',
        );
      if (
        enabled &&
        !(
          isTrustedExternalDevice(device) &&
          (await this.policy.readTrustPolicy()).enabled
        )
      )
        throw new ConflictException(
          'Remember this device before letting workflows connect it.',
        );
      await this.devices.setUnattendedConnect(id, enabled);
      return Object.assign(device, { unattendedConnect: enabled });
    });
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
    const started = await this.connect(
      id,
      actor,
      limits.maxOpenDevices,
      limits.maxSessionSeconds,
    );
    const attemptId = started.attemptId;
    try {
      const ready = await this.awaitUnattendedReady(started, actor, signal);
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

  /** Stops skipping verification for this device and removes its secret when attached. */
  forgetTrust(id: string, actor: ExternalDeviceActor) {
    return this.lock.run(id, async () => {
      const device = await this.get(id, actor);
      await this.devices.forgetTrust(id);
      this.trustAttempts.delete(id);
      const { attemptId, state } = device.connection;
      if (attemptId && device.attemptId === attemptId && state === 'ready')
        await this.broker.untrust(id, attemptId).catch(() => undefined);
      return Object.assign(device, forgottenTrust);
    });
  }

  disconnect(id: string, actor: ExternalDeviceActor) {
    return this.lock.run(id, async () => {
      const device = await this.get(id, actor);
      if (device.attemptId) await this.attempts.detach(device);
      const connection = {
        ...disconnected(device.connection),
        observedAt: new Date().toISOString(),
      };
      await this.devices.updateDetached(id, { connection });
      return Object.assign(device, { connection });
    });
  }

  forget(id: string, actor: ExternalDeviceActor) {
    return this.lock.run(id, async () => {
      const device = await this.get(id, actor);
      if (device.attemptId) await this.attempts.detach(device);
      await this.devices.deleteDetached(id);
      this.trustAttempts.delete(id);
      return { id };
    });
  }

  private assertCanChangeEndpoint(
    device: ExternalAndroidDevice,
    actor: ExternalDeviceActor,
  ) {
    requireEnrollment(actor);
    if (device.transport !== 'tcp' || actor.userId !== device.ownerUserId)
      throw new ForbiddenException('Only the owner can change a TCP address.');
    if (device.attemptId && device.connection.state !== 'offline')
      throw new ConflictException('Disconnect before changing the address.');
  }

  /** Admits a new attempt in the reservation transaction that enforces the open-device limit. */
  private async reserveAttempt(
    device: ExternalAndroidDevice,
    selector: string,
    limits: { maxOpenDevices?: number; maxSessionSeconds?: number },
  ) {
    const attemptId = randomUUID();
    const connection: ExternalDeviceConnection = {
      ...disconnected(device.connection),
      attemptId,
      state: 'connecting',
      observedAt: new Date().toISOString(),
    };
    await this.devices
      .transaction(async (manager) => {
        await assertOpenDeviceSlot(
          manager,
          this.features,
          device.ownerUserId,
          limits.maxOpenDevices,
        );
        const admitted = await this.devices.reserveAttempt(manager, device.id, {
          selector,
          attemptId,
          connection,
          lastActivityAt: null,
          maxSessionSeconds: limits.maxSessionSeconds ?? null,
        });
        if (!admitted)
          throw new ConflictException('Device connection changed.');
      })
      .catch(rethrowAlreadyRegistered);
    Object.assign(device, { attemptId, connection, selector });
    return attemptId;
  }

  /** Asks the broker to attach the reserved attempt; null when it could not. */
  private async requestAttachment(
    device: ExternalAndroidDevice,
    attemptId: string,
  ) {
    const measure = this.metrics?.beginExternalAttachmentOperation(
      device.transport,
      'connect',
    );
    try {
      const observation = await this.broker.connect(device.id, attemptId, {
        transport: device.transport,
        selector: device.selector,
      });
      const recorded = await this.attempts.record(device, observation);
      measure?.(recorded.connection.failure ?? recorded.connection.state);
      return recorded;
    } catch {
      measure?.('broker_unavailable');
      return null;
    }
  }

  /** Polls the attempt a workflow started until it is ready, or fails once nobody can finish it. */
  private async awaitUnattendedReady(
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
        this.unattendedSettled(current, attemptId) ||
        Date.now() >= deadline
      )
        throw unattendedFailed();
      await setTimeout(1_000, undefined, { signal });
      current = await this.refresh(id, actor).catch(() => current);
    }
    return current.connection.attachmentId;
  }

  private unattendedSettled(device: ExternalAndroidDevice, attemptId: string) {
    const { state } = device.connection;
    return (
      state === 'offline' ||
      state === 'disconnected' ||
      // Remembered verification runs once per attempt; nobody is here to finish it.
      (this.trustAttempts.get(device.id) === attemptId &&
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
          await this.devices.updateDetached(id, {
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

  /** Saves a new device-held secret after a person verified this attachment. */
  private async remember(device: ExternalAndroidDevice) {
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
  private async verifyRemembered(
    device: ExternalAndroidDevice,
    actor: ExternalDeviceActor,
  ) {
    const { attemptId, state } = device.connection;
    if (
      !attemptId ||
      device.attemptId !== attemptId ||
      (state !== 'awaiting_verification' && state !== 'awaiting_usb_replug') ||
      (!actor.administrator && !actor.canEnroll) ||
      !isTrustedExternalDevice(device) ||
      this.trustAttempts.get(device.id) === attemptId ||
      !(await this.policy.readTrustPolicy()).enabled
    )
      return device;
    this.trustAttempts.set(device.id, attemptId);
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

  private async getForConnection(id: string, actor: ExternalDeviceActor) {
    const device = await this.get(id, actor);
    if (device.transport === 'usb' && device.ownerUserId !== actor.userId)
      throw new NotFoundException('External device not found.');
    return device;
  }
}

/** The owner acting through a workflow, with enrollment and use already authorized. */
const workflowActor = (ownerUserId: string): ExternalDeviceActor => ({
  userId: ownerUserId,
  administrator: false,
  canEnroll: true,
  canUse: true,
});

function requireAttempt(device: ExternalAndroidDevice, attemptId: string) {
  if (
    device.attemptId !== attemptId ||
    device.connection.attemptId !== attemptId
  ) {
    throw new ConflictException('Device connection changed.');
  }
}
