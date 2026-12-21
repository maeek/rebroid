import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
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
} from '@rebroid/core/android/android-device';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { MetricsService } from '../../../metrics/metrics.service';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import {
  forgottenTrust,
  isTrustedExternalDevice,
} from './external-device-trust';
import type {
  ExternalDeviceAvailabilityDto,
  ExternalDeviceTcpCheckDto,
} from './external-android-device.dto';
import { openDeviceQuotaError } from '../../common/services/open-device-quota';
import {
  OPEN_MACHINE_LEDGER,
  type OpenMachineLedgerPort,
} from '../../../open-machine-ledger/contracts/open-machine-ledger.port';
import type { ExternalAttachmentReservationPort } from '../../contracts/external-attachment-reservation.port';
import type { ExternalDeviceInventoryPort } from '../../contracts/external-device-inventory.port';
import {
  disconnected,
  ExternalDeviceAttempts,
} from './external-device-attempts.service';
import { ExternalDeviceOperationLock } from './external-device-operation-lock';
import {
  requireAdministrator,
  requireEnrollment,
  requireUsbAdministrator,
  requireUse,
  type ExternalDeviceActor,
} from './external-device-permissions';
import { ExternalDevicePolicyService } from './external-device-policy.service';
import { ExternalDeviceRememberedVerification } from './external-device-remembered-verification.service';
import { ExternalDevicesRepository } from './external-devices.repository';

export type { ExternalDeviceActor } from './external-device-permissions';

type RegisterExternalDevice = { name: string } & (
  | { transport: 'tcp'; endpoint: string }
  | { transport: 'usb'; candidateId: string }
);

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
 * Enrollment and connection of external devices. Connection operations hold the device's operation lock, and writes are bound to the current attempt.
 */
@Injectable()
export class ExternalAndroidDevicesService
  implements ExternalAttachmentReservationPort, ExternalDeviceInventoryPort
{
  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly policy: ExternalDevicePolicyService,
    private readonly attempts: ExternalDeviceAttempts,
    private readonly lock: ExternalDeviceOperationLock,
    private readonly remembered: ExternalDeviceRememberedVerification,
    @Inject(OPEN_MACHINE_LEDGER)
    private readonly ledger: OpenMachineLedgerPort,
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

  async listExternalDevices() {
    return (await this.devices.listInventory()).map(({ id, name }) => ({
      id,
      name,
    }));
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
    if (!saved.enabled) this.remembered.reset();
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
      return this.remembered.verify(recorded, actor);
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
      return this.remembered.verify(await this.attempts.observe(device), actor);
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
      const remembered = await this.remembered.remember(device);
      if (unattendedConnect && isTrustedExternalDevice(remembered)) {
        await this.devices.setUnattendedConnect(id, true);
        remembered.unattendedConnect = true;
      }
      return remembered;
    });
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

  /** Stops skipping verification for this device and removes its secret when attached. */
  forgetTrust(id: string, actor: ExternalDeviceActor) {
    return this.lock.run(id, async () => {
      const device = await this.get(id, actor);
      await this.devices.forgetTrust(id);
      this.remembered.forget(id);
      const { attemptId, state } = device.connection;
      if (attemptId && device.attemptId === attemptId && state === 'ready')
        await this.broker.untrust(id, attemptId).catch(() => undefined);
      return Object.assign(device, forgottenTrust);
    });
  }

  /** Remembered devices of every account, for administrators. Expired ones are left out. */
  async listRemembered(actor: ExternalDeviceActor) {
    requireAdministrator(actor);
    const now = Date.now();
    return (await this.devices.findRemembered()).filter((device) =>
      isTrustedExternalDevice(device, now),
    );
  }

  /**
   * Forgets the remembered verification of each device, whoever owns it, as {@link forgetTrust} does.
   * Returns the devices it forgot; a device that no longer exists is skipped.
   */
  async forgetTrustOfDevices(
    ids: readonly string[],
    actor: ExternalDeviceActor,
  ) {
    requireAdministrator(actor);
    const forgotten: ExternalAndroidDevice[] = [];
    for (const id of new Set(ids)) {
      try {
        forgotten.push(await this.forgetTrust(id, actor));
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
    return forgotten;
  }

  /** The devices attached now, for the impact of turning Android off. */
  async countAttached() {
    return (await this.devices.findActive()).length;
  }

  /**
   * Detaches every attached device through its current attachment, which ends its viewer sessions, and keeps
   * its enrollment. For turning Android off.
   */
  async detachAll(signal: AbortSignal) {
    for (const { id } of await this.devices.findActive()) {
      signal.throwIfAborted();
      await this.lock.run(id, async () => {
        const device = await this.devices.findById(id);
        if (!device?.attemptId) return;
        await this.attempts.detach(device);
        await this.devices.updateDetached(id, {
          connection: {
            ...disconnected(device.connection),
            observedAt: new Date().toISOString(),
          },
        });
      });
    }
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
      this.remembered.forget(id);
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
        await this.ledger.assertOpenMachineSlot(
          manager,
          device.ownerUserId,
          limits.maxOpenDevices,
          openDeviceQuotaError,
          'feature.android',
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

  private async getForConnection(id: string, actor: ExternalDeviceActor) {
    const device = await this.get(id, actor);
    if (device.transport === 'usb' && device.ownerUserId !== actor.userId)
      throw new NotFoundException('External device not found.');
    return device;
  }
}

function requireAttempt(device: ExternalAndroidDevice, attemptId: string) {
  if (
    device.attemptId !== attemptId ||
    device.connection.attemptId !== attemptId
  ) {
    throw new ConflictException('Device connection changed.');
  }
}
