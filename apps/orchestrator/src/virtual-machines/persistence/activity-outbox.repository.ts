import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, type Repository } from 'typeorm';
import { ActivityOutboxRow } from './activity-outbox.entity';

/** Rows of the activity outbox, oldest first. */
@Injectable()
export class ActivityOutboxRepository {
  constructor(
    @InjectRepository(ActivityOutboxRow)
    private readonly rows: Repository<ActivityOutboxRow>,
  ) {}

  async add(occurredAt: string, payload: string): Promise<void> {
    await this.rows.insert({ occurredAt, payload });
  }

  /** The oldest rows, in the order they were added. */
  oldest(limit: number): Promise<ActivityOutboxRow[]> {
    return this.rows.find({ order: { id: 'ASC' }, take: limit });
  }

  async delete(id: number): Promise<void> {
    await this.rows.delete({ id });
  }

  /** Removes rows of changes that happened before the cutoff (an ISO time); returns how many. */
  async deleteBefore(cutoff: string): Promise<number> {
    const result = await this.rows.delete({ occurredAt: LessThan(cutoff) });
    return result.affected ?? 0;
  }

  count(): Promise<number> {
    return this.rows.count();
  }
}
