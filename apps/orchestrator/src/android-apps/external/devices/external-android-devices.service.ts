import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import {
  createExternalAdbTcpAllowlist,
  isExternalAdbTcpAllowlistEntry,
  type ExternalDeviceConnection,
  type ExternalDeviceTrustPolicy,
  type ExternalWirelessPairing,
  type ExternalDeviceVerificationProof,
} from '@rebroid/android-application-core/android-device';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { IsNull, Not, type EntityManager, type Repository } from 'typeorm';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { MetricsService } from '../../../metrics/metrics.service';
import { ExternalAndroidDevice } from './external-android-device.entity';
import { isTrustedExternalDevice, trustExpiry } from './external-device-trust';
import type {
  ExternalDeviceAvailabilityDto,
  ExternalDeviceTcpCheckDto,
} from './external-android-device.dto';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { SettingsService } from '../../../settings/settings.service';
import { assertOpenDeviceSlot } from '../../common/services/open-device-quota';
import type { ExternalAttachmentReservationPort } from '../../contracts/external-attachment-reservation.port';

export interface ExternalDeviceActor {
  userId: string;
  administrator: boolean;
  canEnroll?: boolean;
  canUse?: boolean;
}

type RegisterExternalDevice = { name: string } & (
  | { transport: 'tcp'; endpoint: string }
  | { transport: 'usb'; candidateId: string }
);

const disconnected = (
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

const forgottenTrust = {
  trustDigest: null,
  trustedAt: null,
  trustExpiresAt: null,
  unattendedConnect: false,
} as const;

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

@Injectable()
export class ExternalAndroidDevicesService
  implements OnModuleInit, ExternalAttachmentReservationPort
{
  private readonly inflight = new Set<string>();
  // The connection attempt that last tried remembered verification, per device.
  private readonly trustAttempts = new Map<string, string>();

  constructor(
    @InjectRepository(ExternalAndroidDevice)
    private readonly devices: Repository<ExternalAndroidDevice>,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly config: ConfigService,
    @Optional() private readonly features?: FeatureFlagsService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async onModuleInit() {
    for (const device of await this.activeDevices()) {
      await this.devices.update(
        { id: device.id, attemptId: device.attemptId! },
        {
          connection: {
            ...disconnected(device.connection),
            state: 'offline',
            failure: 'verification_required',
            observedAt: new Date().toISOString(),
          },
        },
      );
    }
  }

  @Cron('*/5 * * * * *', {
    name: 'external-adb-observations',
    waitForCompletion: true,
  })
  async synchronize() {
    const devices = await this.activeDevices();
    if (!devices.length) return;
    const inactivity =
      (await this.settings?.getSettings())?.defaultInactivityTimeoutSeconds ??
      0;
    const quotaEnabled = this.features?.isEnabled('feature.resource-quota');
    const timeoutFor = (device: ExternalAndroidDevice) =>
      Math.min(
        inactivity > 0 ? inactivity : Infinity,
        quotaEnabled ? (device.maxSessionSeconds ?? Infinity) : Infinity,
      );
    const activity = new Map<string, number>();
    if (
      devices.some(
        (device) =>
          device.connection.state === 'ready' &&
          Number.isFinite(timeoutFor(device)),
      )
    ) {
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
    }
    for (let offset = 0; offset < devices.length; offset += 8) {
      await Promise.all(
        devices.slice(offset, offset + 8).map(async (device) => {
          if (this.inflight.has(device.id)) return;
          await this.exclusive(device.id, async () => {
            const current = await this.devices.findOneBy({ id: device.id });
            if (!current?.attemptId) return;
            if (!this.isEnabled()) {
              await this.invalidate(current, 'verification_required');
              return;
            }
            const timeout = timeoutFor(current);
            if (
              Number.isFinite(timeout) &&
              current.connection.state === 'ready' &&
              current.connection.attachmentId
            ) {
              const lastActivity = Math.max(
                current.lastActivityAt?.getTime() ?? 0,
                activity.get(current.connection.attachmentId) ?? 0,
              );
              if (
                lastActivity &&
                Date.now() - lastActivity >= timeout * 1_000
              ) {
                await this.invalidate(current, 'attempt_expired');
                return;
              }
            }
            if (current.connection.state === 'offline')
              await this.invalidate(current);
            else await this.observe(current);
          });
        }),
      );
    }
  }

  async availability(): Promise<ExternalDeviceAvailabilityDto> {
    if (!this.broker.enabled)
      return { enabled: false, status: 'not_configured' };
    if (!this.isEnabled())
      return { enabled: false, status: 'feature_disabled' };
    try {
      const signal = AbortSignal.timeout(1500);
      const [readiness] = await Promise.all([
        this.broker.checkReadiness(signal),
        this.broker.synchronizeViewerFeatures(signal),
      ]);
      if (!this.isEnabled())
        return { enabled: false, status: 'feature_disabled' };
      return {
        enabled: true,
        status: 'available',
        usb: readiness.externalAdb.usb,
        rememberDevices: (await this.readTrustPolicy()).enabled,
      };
    } catch {
      return { enabled: false, status: 'broker_unavailable' };
    }
  }

  private isEnabled() {
    return (
      this.broker.enabled &&
      (this.features?.isEnabled('feature.external-devices') ?? false)
    );
  }

  assertEnabled() {
    this.features?.assertEnabled('feature.external-devices');
    if (!this.isEnabled())
      throw new ForbiddenException('External ADB is disabled.');
  }

  list(actor: ExternalDeviceActor) {
    return this.devices.find({
      where: actor.administrator
        ? [
            { transport: 'tcp' },
            { transport: 'usb', ownerUserId: actor.userId },
          ]
        : { transport: 'tcp', ownerUserId: actor.userId },
      order: { createdAt: 'DESC' },
    });
  }

  async readOwnedAttachmentId(
    transaction: EntityManager,
    deviceId: string,
    ownerUserId: string,
  ) {
    const device = await transaction
      .getRepository(ExternalAndroidDevice)
      .findOne({
        where: { id: deviceId, ownerUserId },
        select: { connection: true },
      });
    return device?.connection.attachmentId ?? null;
  }

  async get(id: string, actor: ExternalDeviceActor) {
    const device = await this.devices.findOneBy({ id });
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
    this.requireEnrollment(actor);
    this.requireUsbAdministrator(actor);
    this.assertEnabled();
    await this.broker.synchronizeViewerFeatures();
    return this.broker.listCandidates();
  }

  async pairWireless(
    input: ExternalWirelessPairing,
    actor: ExternalDeviceActor,
  ) {
    this.requireEnrollment(actor);
    this.requireUse(actor);
    this.assertEnabled();
    await this.broker.synchronizeViewerFeatures();
    return this.broker.pairWireless(input);
  }

  async checkTcpEndpoint(
    endpoint: string,
    actor: ExternalDeviceActor,
  ): Promise<ExternalDeviceTcpCheckDto> {
    this.requireEnrollment(actor);
    this.assertEnabled();
    if (!(await this.isApprovedTcpEndpoint(endpoint)))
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
    this.requireEnrollment(actor);
    this.assertEnabled();
    let selector: string;
    if (input.transport === 'usb') {
      this.requireUsbAdministrator(actor);
      await this.broker.synchronizeViewerFeatures();
      selector = (await this.broker.resolveCandidate(input.candidateId))
        .selector;
    } else {
      selector = input.endpoint;
      if (!(await this.isApprovedTcpEndpoint(selector))) {
        throw new BadRequestException({
          code: 'external_adb_endpoint_forbidden',
          message: 'Select an approved TCP endpoint.',
        });
      }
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
    try {
      await this.devices.insert(device);
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'SQLITE_CONSTRAINT_UNIQUE'
      ) {
        throw new ConflictException({
          code: 'external_adb_already_registered',
          message: 'This device is already registered.',
        });
      }
      throw error;
    }
    return this.devices.findOneByOrFail({ id: device.id });
  }

  async readTcpPolicy() {
    const saved = await this.settings?.readExternalAdbTcpPolicy();
    if (saved) return saved;
    const endpoints =
      this.config.get<string[]>('app.externalAdb.tcpEndpoints') ?? [];
    return {
      revision: 0,
      endpoints: [...new Set(endpoints.filter(isExternalAdbTcpAllowlistEntry))],
    };
  }

  async updateTcpPolicy(revision: number, endpoints: string[]) {
    if (!this.settings)
      throw new ServiceUnavailableException('Settings are unavailable.');
    const saved = await this.settings.updateExternalAdbTcpPolicy(
      revision,
      endpoints,
    );
    if (this.broker.enabled) {
      await this.broker
        .synchronizeViewerFeatures(AbortSignal.timeout(1500))
        .catch(() => undefined);
    }
    return saved;
  }

  async readTrustPolicy(): Promise<ExternalDeviceTrustPolicy> {
    return (
      (await this.settings?.readExternalDeviceTrustPolicy()) ?? {
        enabled: false,
        days: null,
      }
    );
  }

  async updateTrustPolicy(policy: ExternalDeviceTrustPolicy) {
    if (!this.settings)
      throw new ServiceUnavailableException('Settings are unavailable.');
    const saved = await this.settings.updateExternalDeviceTrustPolicy(policy);
    if (!saved.enabled) {
      await this.devices.update({ trustDigest: Not(IsNull()) }, forgottenTrust);
      this.trustAttempts.clear();
      return saved;
    }
    // Apply a changed duration to devices that are already remembered.
    const trusted = await this.devices.find({
      where: { trustDigest: Not(IsNull()) },
      select: { id: true, trustDigest: true, trustedAt: true },
    });
    for (const device of trusted) {
      if (!device.trustedAt) continue;
      await this.devices.update(
        { id: device.id, trustDigest: device.trustDigest! },
        { trustExpiresAt: trustExpiry(device.trustedAt, saved.days) },
      );
    }
    return saved;
  }

  private async isApprovedTcpEndpoint(endpoint: string) {
    return createExternalAdbTcpAllowlist(
      (await this.readTcpPolicy()).endpoints,
    )(endpoint);
  }

  connect(
    id: string,
    actor: ExternalDeviceActor,
    maxOpenDevices?: number,
    maxSessionSeconds?: number,
    endpoint?: string,
  ) {
    return this.exclusive(id, async () => {
      this.requireUse(actor);
      const device = await this.getForConnection(id, actor);
      this.assertEnabled();
      if (endpoint !== undefined) {
        this.requireEnrollment(actor);
        if (device.transport !== 'tcp' || actor.userId !== device.ownerUserId)
          throw new ForbiddenException(
            'Only the owner can change a TCP address.',
          );
        if (device.attemptId && device.connection.state !== 'offline')
          throw new ConflictException(
            'Disconnect before changing the address.',
          );
      }
      const selector = endpoint ?? device.selector;
      await this.broker.synchronizeViewerFeatures();
      if (device.attemptId && device.connection.state !== 'offline')
        return this.observe(device);
      if (
        device.transport === 'tcp' &&
        !(await this.isApprovedTcpEndpoint(selector))
      ) {
        throw new BadRequestException({
          code: 'external_adb_endpoint_forbidden',
          message: 'Select an approved TCP endpoint.',
        });
      }
      if (device.attemptId) await this.detach(device);
      const attemptId = randomUUID();
      const connection: ExternalDeviceConnection = {
        ...disconnected(device.connection),
        attemptId,
        state: 'connecting',
        observedAt: new Date().toISOString(),
      };
      await this.devices.manager
        .transaction(async (manager) => {
          if (this.features?.isEnabled('feature.resource-quota')) {
            await assertOpenDeviceSlot(
              manager,
              device.ownerUserId,
              maxOpenDevices,
            );
          }
          const admitted = await manager
            .getRepository(ExternalAndroidDevice)
            .update(
              { id, attemptId: IsNull() },
              {
                selector,
                attemptId,
                connection,
                lastActivityAt: null,
                maxSessionSeconds: maxSessionSeconds ?? null,
              },
            );
          if (admitted.affected !== 1)
            throw new ConflictException('Device connection changed.');
        })
        .catch((error: unknown) => {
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
        });
      Object.assign(device, { attemptId, connection, selector });
      const measure = this.metrics?.beginExternalAttachmentOperation(
        device.transport,
        'connect',
      );
      let recorded: ExternalAndroidDevice;
      try {
        const observation = await this.broker.connect(id, attemptId, {
          transport: device.transport,
          selector: device.selector,
        });
        recorded = await this.record(device, observation);
        measure?.(recorded.connection.failure ?? recorded.connection.state);
      } catch {
        measure?.('broker_unavailable');
        return this.invalidate(device);
      }
      return this.verifyRemembered(recorded, actor);
    });
  }

  async recordAttachmentActivity(id: string, attachmentId: string) {
    await this.devices
      .createQueryBuilder()
      .update()
      .set({ lastActivityAt: new Date() })
      .where(
        "id = :id AND json_extract(connection, '$.attachmentId') = :attachmentId",
        { id, attachmentId },
      )
      .execute();
  }

  refresh(id: string, actor: ExternalDeviceActor) {
    return this.exclusive(id, async () => {
      if (!actor.canEnroll) this.requireUse(actor);
      const device = await this.getForConnection(id, actor);
      if (!this.isEnabled()) return device;
      return this.verifyRemembered(await this.observe(device), actor);
    });
  }

  async instructions(
    id: string,
    attemptId: string,
    actor: ExternalDeviceActor,
  ) {
    this.requireEnrollment(actor);
    this.assertEnabled();
    const device = await this.getForConnection(id, actor);
    this.requireAttempt(device, attemptId);
    return this.broker.instructions(id, attemptId);
  }

  verify(
    id: string,
    attemptId: string,
    proof: ExternalDeviceVerificationProof,
    actor: ExternalDeviceActor,
    code?: string,
  ) {
    this.requireEnrollment(actor);
    return this.exclusive(id, async () => {
      this.assertEnabled();
      const device = await this.getForConnection(id, actor);
      this.requireAttempt(device, attemptId);
      const measure = this.metrics?.beginExternalAttachmentOperation(
        device.transport,
        'verify',
      );
      let recorded: ExternalAndroidDevice;
      try {
        recorded = await this.record(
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
    this.requireEnrollment(actor);
    if (unattendedConnect) this.requireUse(actor);
    return await this.exclusive(id, async () => {
      this.assertEnabled();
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
      if (!(await this.readTrustPolicy()).enabled)
        throw new ForbiddenException({
          code: 'external_device_trust_disabled',
          message: 'Remembered devices are turned off.',
        });
      const remembered = await this.remember(device);
      if (unattendedConnect && isTrustedExternalDevice(remembered)) {
        await this.devices.update({ id }, { unattendedConnect: true });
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
      this.isEnabled() &&
      (await this.readTrustPolicy()).enabled
    );
  }

  async setUnattendedConnect(
    id: string,
    actor: ExternalDeviceActor,
    enabled: boolean,
  ) {
    this.requireEnrollment(actor);
    this.requireUse(actor);
    return await this.exclusive(id, async () => {
      this.assertEnabled();
      const device = await this.get(id, actor);
      if (device.ownerUserId !== actor.userId)
        throw new ForbiddenException(
          'Only the owner can let workflows connect this device.',
        );
      if (
        enabled &&
        !(
          isTrustedExternalDevice(device) &&
          (await this.readTrustPolicy()).enabled
        )
      )
        throw new ConflictException(
          'Remember this device before letting workflows connect it.',
        );
      await this.devices.update({ id }, { unattendedConnect: enabled });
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
    this.assertEnabled();
    const device = await this.devices.findOneBy({ id });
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
    const actor = {
      userId: ownerUserId,
      administrator: false,
      canEnroll: true,
      canUse: true,
    };
    let current = await this.connect(
      id,
      actor,
      limits.maxOpenDevices,
      limits.maxSessionSeconds,
    );
    const attemptId = current.attemptId;
    try {
      const deadline = Date.now() + unattendedConnectMs;
      while (
        current.connection.state !== 'ready' ||
        !current.connection.attachmentId
      ) {
        const settled =
          current.connection.state === 'offline' ||
          current.connection.state === 'disconnected' ||
          // Remembered verification runs once per attempt; nobody is here to finish it.
          (this.trustAttempts.get(id) === attemptId &&
            waitingForPerson.has(current.connection.state)) ||
          current.connection.state === 'awaiting_android_approval';
        if (
          !attemptId ||
          current.attemptId !== attemptId ||
          settled ||
          Date.now() >= deadline
        )
          throw unattendedFailed();
        await setTimeout(1_000, undefined, { signal });
        current = await this.refresh(id, actor).catch(() => current);
      }
      return { attachmentId: current.connection.attachmentId, connected: true };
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
    const device = await this.devices.findOneBy({ id });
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

  private async releaseAttempt(id: string, attemptId: string) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.exclusive(id, async () => {
          const device = await this.devices.findOneBy({ id });
          if (!device || device.attemptId !== attemptId) return;
          await this.detach(device);
          await this.devices.update(
            { id, attemptId: IsNull() },
            {
              connection: {
                ...disconnected(device.connection),
                observedAt: new Date().toISOString(),
              },
            },
          );
        });
      } catch (error) {
        // Another connection operation holds the device; let it finish first.
        if (!this.inflight.has(id) || attempt >= 20) throw error;
        await setTimeout(250);
      }
    }
  }

  /** Stops skipping verification for this device and removes its secret when attached. */
  forgetTrust(id: string, actor: ExternalDeviceActor) {
    return this.exclusive(id, async () => {
      const device = await this.get(id, actor);
      await this.devices.update({ id }, forgottenTrust);
      this.trustAttempts.delete(id);
      const { attemptId, state } = device.connection;
      if (attemptId && device.attemptId === attemptId && state === 'ready')
        await this.broker.untrust(id, attemptId).catch(() => undefined);
      return Object.assign(device, forgottenTrust);
    });
  }

  /** Saves a new device-held secret after a person verified this attachment. */
  private async remember(device: ExternalAndroidDevice) {
    const attemptId = device.attemptId;
    if (!attemptId) return device;
    try {
      const { digest } = await this.broker.trust(device.id, attemptId);
      const policy = await this.readTrustPolicy();
      if (!policy.enabled) return device;
      const trustedAt = new Date();
      const trust = {
        trustDigest: digest,
        trustedAt,
        trustExpiresAt: trustExpiry(trustedAt, policy.days),
      };
      const saved = await this.devices.update(
        { id: device.id, attemptId },
        trust,
      );
      if (saved.affected === 1) Object.assign(device, trust);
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
      !(await this.readTrustPolicy()).enabled
    )
      return device;
    this.trustAttempts.set(device.id, attemptId);
    const measure = this.metrics?.beginExternalAttachmentOperation(
      device.transport,
      'verify',
    );
    try {
      const recorded = await this.record(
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

  disconnect(id: string, actor: ExternalDeviceActor) {
    return this.exclusive(id, async () => {
      const device = await this.get(id, actor);
      if (device.attemptId) await this.detach(device);
      const connection = {
        ...disconnected(device.connection),
        observedAt: new Date().toISOString(),
      };
      await this.devices.update({ id, attemptId: IsNull() }, { connection });
      return Object.assign(device, { connection });
    });
  }

  private async getForConnection(id: string, actor: ExternalDeviceActor) {
    const device = await this.get(id, actor);
    if (device.transport === 'usb' && device.ownerUserId !== actor.userId)
      throw new NotFoundException('External device not found.');
    return device;
  }

  private requireUsbAdministrator(actor: ExternalDeviceActor) {
    if (!actor.administrator)
      throw new ForbiddenException(
        'Only administrators can enroll USB devices.',
      );
  }

  forget(id: string, actor: ExternalDeviceActor) {
    return this.exclusive(id, async () => {
      const device = await this.get(id, actor);
      if (device.attemptId) await this.detach(device);
      await this.devices.delete({ id, attemptId: IsNull() });
      this.trustAttempts.delete(id);
      return { id };
    });
  }

  private activeDevices() {
    return this.devices.find({ where: { attemptId: Not(IsNull()) } });
  }

  private async observe(device: ExternalAndroidDevice) {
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

  private async record(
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
    const displaySize =
      (connection.state === 'ready' && connection.displaySize) ||
      device.connection.displaySize;
    // Keep what the device last reported, so it can be described while offline.
    const profile =
      (connection.state === 'ready' && connection.profile) ||
      device.connection.profile;
    connection = {
      ...connection,
      displaySize,
      ...(profile && { profile }),
    };
    const changed = await this.devices.update(
      { id: device.id, attemptId },
      {
        connection,
        ...(connection.state === 'ready' &&
          device.connection.state !== 'ready' && {
            lastActivityAt: new Date(),
          }),
      },
    );
    if (changed.affected !== 1)
      throw new ConflictException('Device connection changed.');
    return Object.assign(device, { connection });
  }

  private async invalidate(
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
    await this.devices.update(
      { id: device.id, attemptId: device.attemptId },
      { connection },
    );
    Object.assign(device, { connection });
    try {
      await this.detach(device);
    } catch {
      // Keep the attempt for the next reconciliation when the broker returns.
    }
    return device;
  }

  private async detach(device: ExternalAndroidDevice) {
    const attemptId = device.attemptId;
    if (!attemptId) return;
    const connection: ExternalDeviceConnection = {
      ...disconnected(device.connection),
      state: 'offline',
      failure: device.connection.failure ?? 'verification_required',
      observedAt: new Date().toISOString(),
    };
    await this.devices.update({ id: device.id, attemptId }, { connection });
    Object.assign(device, { connection });
    const measure = this.metrics?.beginExternalAttachmentOperation(
      device.transport,
      'detach',
    );
    try {
      await this.broker.detach(device.id, attemptId);
      await this.devices.update(
        { id: device.id, attemptId },
        { attemptId: null },
      );
      measure?.('disconnected');
    } catch (error) {
      measure?.('error');
      throw error;
    }
    device.attemptId = null;
  }

  private requireAttempt(device: ExternalAndroidDevice, attemptId: string) {
    if (
      device.attemptId !== attemptId ||
      device.connection.attemptId !== attemptId
    ) {
      throw new ConflictException('Device connection changed.');
    }
  }

  private requireEnrollment(actor: ExternalDeviceActor) {
    if (!actor.administrator && !actor.canEnroll)
      throw new ForbiddenException(
        'External device enrollment permission is required.',
      );
  }

  private requireUse(actor: ExternalDeviceActor) {
    if (!actor.administrator && !actor.canUse)
      throw new ForbiddenException(
        'External device use permission is required.',
      );
  }

  private async exclusive<T>(id: string, operation: () => Promise<T>) {
    if (this.inflight.has(id))
      throw new ConflictException(
        'A device connection operation is already in progress.',
      );
    this.inflight.add(id);
    try {
      return await operation();
    } finally {
      this.inflight.delete(id);
    }
  }
}
