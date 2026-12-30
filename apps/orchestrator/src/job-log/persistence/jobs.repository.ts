import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Not, Repository } from 'typeorm';
import { JobRow } from './job.entity';

@Injectable()
export class JobsRepository {
  constructor(
    @InjectRepository(JobRow) private readonly jobs: Repository<JobRow>,
  ) {}

  async insert(row: JobRow): Promise<void> {
    await this.jobs.insert(row);
  }

  async update(row: JobRow): Promise<void> {
    await this.jobs.update({ id: row.id }, row);
  }

  find(id: string): Promise<JobRow | null> {
    return this.jobs
      .createQueryBuilder('job')
      .addSelect('job.linesJson')
      .where({ id })
      .getOne();
  }

  /** The latest first, after the job `before` when it is still there. */
  async ended(count: number, before?: string): Promise<JobRow[]> {
    const last = before ? await this.jobs.findOneBy({ id: before }) : null;
    const query = this.jobs
      .createQueryBuilder('job')
      .where({ endedAt: Not(IsNull()) });
    if (last?.endedAt)
      query.andWhere(
        '(job.endedAt < :endedAt OR (job.endedAt = :endedAt AND job.id < :id))',
        // The query builder leaves dates to the driver, which knows none.
        { endedAt: this.stored(last.endedAt), id: last.id },
      );
    return query
      .orderBy('job.endedAt', 'DESC')
      .addOrderBy('job.id', 'DESC')
      .take(count)
      .getMany();
  }

  /** Ends what started before `time` and never came to its end. */
  async endOpen(error: string, time: Date, endedAt: Date): Promise<void> {
    await this.jobs.update(
      { endedAt: IsNull(), startedAt: LessThan(time) },
      { state: 'failed', error, endedAt },
    );
  }

  /** Keeps the newest `count` that ended after `time`. */
  async forget(time: Date, count: number): Promise<void> {
    await this.jobs.delete({ endedAt: LessThan(time) });
    const [oldest] = await this.jobs.find({
      where: { endedAt: Not(IsNull()) },
      order: { endedAt: 'DESC', id: 'DESC' },
      skip: count,
      take: 1,
    });
    if (oldest?.endedAt)
      await this.jobs
        .createQueryBuilder()
        .delete()
        .where(
          'endedAt IS NOT NULL AND (endedAt < :endedAt OR (endedAt = :endedAt AND id <= :id))',
          { endedAt: this.stored(oldest.endedAt), id: oldest.id },
        )
        .execute();
  }

  private stored(time: Date): unknown {
    const { driver } = this.jobs.manager.connection;
    const column = this.jobs.metadata.findColumnWithPropertyName('endedAt');
    return column ? driver.preparePersistentValue(time, column) : time;
  }
}
