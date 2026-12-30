import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { StoragePoolRef } from '@rebroid/libvirt-adapter/contracts';
import type { Repository } from 'typeorm';
import { GuestToolsImage } from './guest-tools-image.entity';

export type NewGuestToolsImage = Pick<
  GuestToolsImage,
  'volume' | 'approvedByUserId'
> &
  Partial<Pick<GuestToolsImage, 'sourceUrl' | 'sha256'>>;

@Injectable()
export class GuestToolsImageRepository {
  constructor(
    @InjectRepository(GuestToolsImage)
    private readonly rows: Repository<GuestToolsImage>,
  ) {}

  listHost(hostId: string): Promise<GuestToolsImage[]> {
    return this.rows.find({ where: { hostId }, order: { volume: 'ASC' } });
  }

  listPool({ hostId, uuid }: StoragePoolRef): Promise<GuestToolsImage[]> {
    return this.rows.findBy({ hostId, poolUuid: uuid });
  }

  /** Keeps the first approval of a volume. */
  async approve(pool: StoragePoolRef, image: NewGuestToolsImage) {
    await this.rows
      .createQueryBuilder()
      .insert()
      .values({
        id: randomUUID(),
        hostId: pool.hostId,
        poolUuid: pool.uuid,
        ...image,
      })
      .orIgnore()
      .execute();
  }

  async forget({ hostId, uuid }: StoragePoolRef, volume: string) {
    await this.rows.delete({ hostId, poolUuid: uuid, volume });
  }
}
