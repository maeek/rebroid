import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import {
  activeBackupJobStatuses,
  BackupJob,
} from '../entities/backup-job.entity';

type NewBackupJob = Pick<
  BackupJob,
  'id' | 'ownerUserId' | 'ownerLabel' | 'optionsJson' | 'estimatedBytes'
>;
export type BackupJobPatch = Partial<
  Pick<
    BackupJob,
    | 'status'
    | 'phase'
    | 'bytesWritten'
    | 'estimatedBytes'
    | 'fileName'
    | 'error'
    | 'stoppedDeviceIdsJson'
    | 'skippedDevicesJson'
    | 'notRestartedDevicesJson'
    | 'startedAt'
    | 'completedAt'
  >
>;

const RECENT_JOBS = 20;

@Injectable()
export class BackupJobsRepository {
  constructor(
    @InjectRepository(BackupJob)
    private readonly jobs: Repository<BackupJob>,
  ) {}

  /** Inserts a queued job unless another job is queued or running; null when one is. */
  createIfIdle(job: NewBackupJob) {
    return this.jobs.manager.transaction(async (manager) => {
      const jobs = manager.getRepository(BackupJob);
      if (await jobs.existsBy({ status: In([...activeBackupJobStatuses]) }))
        return null;
      return jobs.save(
        jobs.create({
          ...job,
          status: 'queued',
          phase: 'awaiting_web_snapshot',
        }),
      );
    });
  }

  findById(id: string) {
    return this.jobs.findOneBy({ id });
  }

  findActive() {
    return this.jobs.findOneBy({ status: In([...activeBackupJobStatuses]) });
  }

  listRecent() {
    return this.jobs.find({
      order: { createdAt: 'DESC', id: 'DESC' },
      take: RECENT_JOBS,
    });
  }

  async update(id: string, patch: BackupJobPatch) {
    await this.jobs.update({ id }, patch);
  }

  /** Moves a job between statuses; false when it is no longer in `from`. */
  async transition(
    id: string,
    from: BackupJob['status'],
    patch: BackupJobPatch,
  ) {
    const result = await this.jobs.update({ id, status: from }, patch);
    return result.affected === 1;
  }

  /** Fails every job a restart interrupted and returns them as they were. */
  async failActive(error: string) {
    const interrupted = await this.jobs.findBy({
      status: In([...activeBackupJobStatuses]),
    });
    if (interrupted.length)
      await this.jobs.update(
        { id: In(interrupted.map(({ id }) => id)) },
        { status: 'failed', phase: 'done', error, completedAt: new Date() },
      );
    return interrupted;
  }
}
