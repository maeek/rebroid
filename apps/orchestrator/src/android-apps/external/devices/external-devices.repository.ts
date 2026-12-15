import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type EntityManager, type Repository } from 'typeorm';
import { ExternalAndroidDevice } from './external-android-device.entity';
import { forgottenTrust } from './external-device-trust';

type DeviceChanges = Parameters<Repository<ExternalAndroidDevice>['update']>[1];

/**
 * External device rows. Connection writes are guarded by the attempt that holds the
 * device, or by the absence of one, so a stale operation cannot overwrite a newer attempt.
 */
@Injectable()
export class ExternalDevicesRepository {
  constructor(
    @InjectRepository(ExternalAndroidDevice)
    private readonly devices: Repository<ExternalAndroidDevice>,
  ) {}

  create(values: Partial<ExternalAndroidDevice>) {
    return this.devices.create(values);
  }

  insert(device: ExternalAndroidDevice) {
    return this.devices.insert(device);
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
      select: { id: true, trustDigest: true, trustedAt: true },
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

  transaction<T>(operation: (manager: EntityManager) => Promise<T>) {
    return this.devices.manager.transaction(operation);
  }

  /** Gives a free device to a new attempt inside the reservation transaction. */
  async reserveAttempt(
    manager: EntityManager,
    id: string,
    changes: DeviceChanges,
  ) {
    const admitted = await manager
      .getRepository(ExternalAndroidDevice)
      .update({ id, attemptId: IsNull() }, changes);
    return admitted.affected === 1;
  }

  /** Writes only while `attemptId` still holds the device. */
  async updateAttempt(id: string, attemptId: string, changes: DeviceChanges) {
    const changed = await this.devices.update({ id, attemptId }, changes);
    return changed.affected === 1;
  }

  /** Writes only while no attempt holds the device. */
  async updateDetached(id: string, changes: DeviceChanges) {
    await this.devices.update({ id, attemptId: IsNull() }, changes);
  }

  deleteDetached(id: string) {
    return this.devices.delete({ id, attemptId: IsNull() });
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

  async setUnattendedConnect(id: string, unattendedConnect: boolean) {
    await this.devices.update({ id }, { unattendedConnect });
  }

  async forgetTrust(id: string) {
    await this.devices.update({ id }, forgottenTrust);
  }

  async forgetAllTrust() {
    await this.devices.update({ trustDigest: Not(IsNull()) }, forgottenTrust);
  }

  /** Changes the expiry only while the same remembered secret is stored. */
  async updateTrustExpiry(
    id: string,
    trustDigest: string,
    trustExpiresAt: Date | null,
  ) {
    await this.devices.update({ id, trustDigest }, { trustExpiresAt });
  }
}
