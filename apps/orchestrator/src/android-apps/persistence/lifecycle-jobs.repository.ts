import { Injectable } from '@nestjs/common';
import { IsNull, type EntityManager } from 'typeorm';
import {
  AndroidAppLifecycleJob,
  AndroidAppLifecycleJobKind,
  AndroidAppLifecycleJobStatus,
  type AndroidAppLifecycleReservation,
} from './android-app-lifecycle-job.entity';

type PendingJob = Pick<AndroidAppLifecycleJob, 'applicationId' | 'kind'> &
  Partial<Pick<AndroidAppLifecycleJob, 'payloadJson'>>;

/** The job row a lifecycle reservation holds: its id, application and kind. */
const reservationKey = ({
  id,
  applicationId,
  kind,
}: AndroidAppLifecycleReservation) => ({ id, applicationId, kind });

/**
 * Lifecycle job reads and writes. Every method runs on the caller's EntityManager, so
 * reservation checks and application writes share one transaction.
 */
@Injectable()
export class LifecycleJobsRepository {
  hasRecreate(manager: EntityManager, applicationId: string) {
    return jobs(manager).existsBy({
      applicationId,
      kind: AndroidAppLifecycleJobKind.Recreate,
    });
  }

  /** Whether the application has a job that is not parked after a failure. */
  hasUnfailed(manager: EntityManager, applicationId: string) {
    return jobs(manager).existsBy({ applicationId, lastError: IsNull() });
  }

  findForApplication(manager: EntityManager, applicationId: string) {
    return jobs(manager).findOneBy({ applicationId });
  }

  findReserved(
    manager: EntityManager,
    reservation: AndroidAppLifecycleReservation,
  ) {
    return jobs(manager).findOneBy(reservationKey(reservation));
  }

  findRunning(
    manager: EntityManager,
    reservation: AndroidAppLifecycleReservation,
  ) {
    return jobs(manager).findOneBy({
      ...reservationKey(reservation),
      status: AndroidAppLifecycleJobStatus.Running,
    });
  }

  listByUpdatedAt(manager: EntityManager) {
    return jobs(manager).find({ order: { updatedAt: 'ASC' } });
  }

  insertPending(manager: EntityManager, job: PendingJob) {
    const repository = jobs(manager);
    return repository.save(
      repository.create({
        ...job,
        status: AndroidAppLifecycleJobStatus.Pending,
        attempts: 0,
      }),
    );
  }

  save(manager: EntityManager, job: AndroidAppLifecycleJob) {
    return jobs(manager).save(job);
  }

  remove(manager: EntityManager, job: AndroidAppLifecycleJob) {
    return jobs(manager).remove(job);
  }

  /** Moves the reserved pending job to running; false when the reservation changed. */
  async claim(
    manager: EntityManager,
    reservation: AndroidAppLifecycleReservation,
  ) {
    const claimed = await jobs(manager).update(
      {
        ...reservationKey(reservation),
        status: AndroidAppLifecycleJobStatus.Pending,
        lastError: IsNull(),
      },
      {
        status: AndroidAppLifecycleJobStatus.Running,
        attempts: () => 'attempts + 1',
      },
    );
    return claimed.affected === 1;
  }

  async requeueInterrupted(
    manager: EntityManager,
    job: AndroidAppLifecycleJob,
  ) {
    const result = await jobs(manager).update(
      { ...reservationKey(job), status: job.status },
      { status: AndroidAppLifecycleJobStatus.Pending, lastError: null },
    );
    return result.affected === 1;
  }

  discard(manager: EntityManager, reservation: AndroidAppLifecycleReservation) {
    return jobs(manager).delete(reservationKey(reservation));
  }

  /** Deletes the reserved running Remove job; false when the reservation changed. */
  async deleteRunningRemoval(
    manager: EntityManager,
    reservation: AndroidAppLifecycleReservation,
  ) {
    const result = await jobs(manager).delete({
      ...reservationKey(reservation),
      kind: AndroidAppLifecycleJobKind.Remove,
      status: AndroidAppLifecycleJobStatus.Running,
    });
    return result.affected === 1;
  }

  deleteForApplication(manager: EntityManager, applicationId: string) {
    return jobs(manager).delete({ applicationId });
  }
}

const jobs = (manager: EntityManager) =>
  manager.getRepository(AndroidAppLifecycleJob);
