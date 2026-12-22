import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { MachineMetadata } from './machine-metadata.entity';

@Injectable()
export class MachineMetadataRepository {
  constructor(
    @InjectRepository(MachineMetadata)
    private readonly rows: Repository<MachineMetadata>,
  ) {}

  list() {
    return this.rows.find();
  }

  count(): Promise<number> {
    return this.rows.count();
  }

  /** Saves and deletes in one transaction; returns the rows as stored. */
  async apply(
    saves: readonly MachineMetadata[],
    removals: readonly { hostId: string; uuid: string }[],
  ): Promise<MachineMetadata[]> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(MachineMetadata);
      for (const { hostId, uuid } of removals) {
        await rows.delete({ hostId, uuid });
      }
      const saved: MachineMetadata[] = [];
      for (const record of saves) {
        saved.push(await rows.save(rows.create(record)));
      }
      return saved;
    });
  }
}
