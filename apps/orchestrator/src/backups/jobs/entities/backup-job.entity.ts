import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

const backupJobStatuses = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type BackupJobStatus = (typeof backupJobStatuses)[number];

/** Statuses of a job that still holds the one backup slot. */
export const activeBackupJobStatuses: readonly BackupJobStatus[] = [
  'queued',
  'running',
];

/** Only rows of older releases hold the phases about devices and volumes. */
const backupJobPhases = [
  'awaiting_web_snapshot',
  'preparing',
  'stopping_devices',
  'databases',
  'apks',
  'volumes',
  'finalizing',
  'starting_devices',
  'done',
] as const;
export type BackupJobPhase = (typeof backupJobPhases)[number];

@Entity({ name: 'backup_jobs' })
export class BackupJob {
  @PrimaryColumn('varchar')
  id!: string;

  @Column({ type: 'text' })
  ownerUserId!: string;

  @Column({ type: 'text' })
  ownerLabel!: string;

  /** What was asked for, as a record only. The options changed between releases. */
  @Column({ type: 'text' })
  optionsJson!: string;

  @Column({ type: 'varchar', default: 'queued' })
  status!: BackupJobStatus;

  @Column({ type: 'varchar', default: 'awaiting_web_snapshot' })
  phase!: BackupJobPhase;

  @Column({ type: 'integer', default: 0 })
  bytesWritten!: number;

  @Column({ type: 'integer', nullable: true })
  estimatedBytes!: number | null;

  /** The backup's name; it is only a finished file once the job completed. */
  @Column({ type: 'text', nullable: true })
  fileName!: string | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  /** Devices a job of an older release stopped, which must start again. */
  @Column({ type: 'text', default: '[]' })
  stoppedDeviceIdsJson!: string;

  /** Devices a job of an older release left out. */
  @Column({ type: 'text', default: '[]' })
  skippedDevicesJson!: string;

  /** Stopped devices that could not be started again, for example because the owner is at the open-device limit. */
  @Column({ type: 'text', default: '[]' })
  notRestartedDevicesJson!: string;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt!: Date | null;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
