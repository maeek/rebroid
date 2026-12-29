import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AlertDestinationRow } from './alert.entities';

@Injectable()
export class AlertDestinationsRepository {
  constructor(
    @InjectRepository(AlertDestinationRow)
    private readonly rows: Repository<AlertDestinationRow>,
  ) {}

  count(): Promise<number> {
    return this.rows.count();
  }

  list(): Promise<AlertDestinationRow[]> {
    return this.rows.find({ order: { name: 'ASC', id: 'ASC' } });
  }

  find(id: string): Promise<AlertDestinationRow | null> {
    return this.rows.findOneBy({ id });
  }

  /** Stores it unless there are `max` already. Returns whether it did. */
  insertWithin(max: number, row: AlertDestinationRow): Promise<boolean> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(AlertDestinationRow);
      if ((await rows.count()) >= max) return false;
      await rows.insert(row);
      return true;
    });
  }

  /** Returns whether it was there. */
  async update(
    id: string,
    changes: Partial<AlertDestinationRow>,
  ): Promise<boolean> {
    return Boolean((await this.rows.update({ id }, changes)).affected);
  }

  /** Its messages go with it. Returns whether it was there. */
  async delete(id: string): Promise<boolean> {
    return Boolean((await this.rows.delete({ id })).affected);
  }
}
