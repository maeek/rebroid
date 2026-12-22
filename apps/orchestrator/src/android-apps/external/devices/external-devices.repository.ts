import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ExternalDeviceConnection } from '@rebroid/core/android/android-device';
import { isDeepStrictEqual } from 'node:util';
import { IsNull, Not, type EntityManager, type Repository } from 'typeorm';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../../../browser-events/contracts/change-bus.port';
import { ExternalAndroidDevice } from './external-android-device.entity';
import { forgottenTrust } from './external-device-trust';

type DeviceChanges = Partial<
  Pick<
    ExternalAndroidDevice,
    | 'selector'
    | 'attemptId'
    | 'connection'
    | 'lastActivityAt'
    | 'maxSessionSeconds'
    | 'trustDigest'
    | 'trustedAt'
    | 'trustExpiresAt'
  >
>;
type StoredDevice = Pick<ExternalAndroidDevice, 'id' | 'ownerUserId'>;

/** A connection as it is stored, without the time it was observed. */
const observed = (connection: ExternalDeviceConnection) =>
  JSON.parse(
    JSON.stringify({ ...connection, observedAt: undefined }),
  ) as unknown;

/** Every attached device is observed every few seconds, usually with the same result. */
const isNews = (
  device: Pick<ExternalAndroidDevice, 'connection'>,
  { connection, ...others }: DeviceChanges,
) =>
  Object.keys(others).length > 0 ||
  (connection !== undefined &&
    !isDeepStrictEqual(observed(connection), observed(device.connection)));

/**
 * External device rows. Connection writes are guarded by the attempt that holds the
 * device, or by the absence of one, so a stale operation cannot overwrite a newer attempt.
 * They take the device as it was before the write. Browsers are told of every write except
 * viewer activity and an observation that found nothing new.
 */
@Injectable()
export class ExternalDevicesRepository {
  constructor(
    @InjectRepository(ExternalAndroidDevice)
    private readonly devices: Repository<ExternalAndroidDevice>,
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
  ) {}

  create(values: Partial<ExternalAndroidDevice>) {
    return this.devices.create(values);
  }

  async insert(device: ExternalAndroidDevice) {
    await this.devices.insert(device);
    this.announce(device);
  }

  findById(id: string) {
    return this.devices.findOneBy({ id });
  }

  findByIdOrFail(id: string) {
    return this.devices.findOneByOrFail({ id });
  }

  /** TCP devices of the user, or for administrators every TCP device and their own USB devices. */
  findVisible(userId: string, administrator: boolean) {
    return this.devices.find({
      where: administrator
        ? [{ transport: 'tcp' }, { transport: 'usb', ownerUserId: userId }]
        : { transport: 'tcp', ownerUserId: userId },
      order: { createdAt: 'DESC' },
    });
  }

  /** Every external device by ID and name. */
  listInventory() {
    return this.devices.find({
      select: { id: true, name: true },
      order: { createdAt: 'ASC' },
    });
  }

  /** Devices that a connection attempt currently holds. */
  findActive() {
    return this.devices.find({ where: { attemptId: Not(IsNull()) } });
  }

  /** Every device with a remembered verification, of every owner and transport. */
  findRemembered() {
    return this.devices.find({
      where: { trustDigest: Not(IsNull()) },
      order: { createdAt: 'DESC' },
    });
  }

  findTrusted() {
    return this.devices.find({
      where: { trustDigest: Not(IsNull()) },
      select: {
        id: true,
        ownerUserId: true,
        trustDigest: true,
        trustedAt: true,
      },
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

  /**
   * Gives a free device to a new attempt; false when another one has it. `admit` can
   * refuse it by throwing, in the same transaction.
   */
  async reserveAttempt(
    device: StoredDevice,
    changes: DeviceChanges,
    admit: (manager: EntityManager) => Promise<void>,
  ) {
    const reserved = await this.devices.manager.transaction(async (manager) => {
      await admit(manager);
      return manager
        .getRepository(ExternalAndroidDevice)
        .update({ id: device.id, attemptId: IsNull() }, changes);
    });
    if (reserved.affected !== 1) return false;
    this.announce(device);
    return true;
  }

  /** Writes only while `attemptId` still holds the device. */
  async updateAttempt(
    device: ExternalAndroidDevice,
    attemptId: string,
    changes: DeviceChanges,
  ) {
    const { affected } = await this.devices.update(
      { id: device.id, attemptId },
      changes,
    );
    if (affected !== 1) return false;
    if (isNews(device, changes)) this.announce(device);
    return true;
  }

  /** Writes only while no attempt holds the device. */
  async updateDetached(device: ExternalAndroidDevice, changes: DeviceChanges) {
    const { affected } = await this.devices.update(
      { id: device.id, attemptId: IsNull() },
      changes,
    );
    if (affected && isNews(device, changes)) this.announce(device);
  }

  async deleteDetached(device: StoredDevice) {
    const { affected } = await this.devices.delete({
      id: device.id,
      attemptId: IsNull(),
    });
    if (affected) this.announce(device);
  }

  /** Records viewer activity only for the attachment that is still current. */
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

  async setUnattendedConnect(device: StoredDevice, unattendedConnect: boolean) {
    await this.devices.update({ id: device.id }, { unattendedConnect });
    this.announce(device);
  }

  async forgetTrust(device: StoredDevice) {
    await this.devices.update({ id: device.id }, forgottenTrust);
    this.announce(device);
  }

  async forgetAllTrust() {
    const trusted = await this.findTrusted();
    await this.devices.update({ trustDigest: Not(IsNull()) }, forgottenTrust);
    for (const device of trusted) this.announce(device);
  }

  /** Changes the expiry only while the same remembered secret is stored. */
  async updateTrustExpiry(
    device: StoredDevice,
    trustDigest: string,
    trustExpiresAt: Date | null,
  ) {
    await this.devices.update(
      { id: device.id, trustDigest },
      { trustExpiresAt },
    );
    this.announce(device);
  }

  private announce({ ownerUserId }: StoredDevice) {
    this.changes.publish('devices', { ownerUserId });
  }
}
