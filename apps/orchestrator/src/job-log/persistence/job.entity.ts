import type { JobState } from '@rebroid/core/contracts/job-values';
import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'jobs' })
export class JobRow {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  kind!: string;

  @Column({ type: 'varchar' })
  state!: JobState;

  @Column({ type: 'varchar', nullable: true })
  subject!: string | null;

  @Column({ type: 'varchar', nullable: true })
  hostId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  hostName!: string | null;

  @Column({ type: 'varchar', nullable: true })
  taskName!: string | null;

  @Column({ type: 'varchar', nullable: true })
  startedByUserId!: string | null;

  @Column({ type: 'integer', nullable: true })
  done!: number | null;

  @Column({ type: 'integer', nullable: true })
  total!: number | null;

  @Column({ type: 'varchar', nullable: true })
  latest!: string | null;

  @Column({ type: 'text' })
  factsJson!: string;

  /** Read only with one job, because a list has no room for it. */
  @Column({ type: 'text', select: false })
  linesJson!: string;

  @Column({ type: 'integer' })
  linesLeftOut!: number;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @Column({ type: 'datetime' })
  startedAt!: Date;

  /** Null while it runs. */
  @Column({ type: 'datetime', nullable: true })
  endedAt!: Date | null;
}
