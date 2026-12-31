import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum AndroidAppLifecycleJobKind {
  Provision = 'provision',
  Start = 'start',
  Recreate = 'recreate',
  InstallApk = 'install_apk',
  Remove = 'remove',
  /** Held while a backup copies the stopped device's data. */
  Backup = 'backup',
}

const lifecycleJobLabels: Record<AndroidAppLifecycleJobKind, string> = {
  [AndroidAppLifecycleJobKind.Provision]: 'setup',
  [AndroidAppLifecycleJobKind.Start]: 'start',
  [AndroidAppLifecycleJobKind.Recreate]: 'runtime recreation',
  [AndroidAppLifecycleJobKind.InstallApk]: 'APK install',
  [AndroidAppLifecycleJobKind.Remove]: 'removal',
  [AndroidAppLifecycleJobKind.Backup]: 'backup',
};

/** The operation a lifecycle job performs, in words an operator reads. */
export const lifecycleJobLabel = (kind: AndroidAppLifecycleJobKind) =>
  lifecycleJobLabels[kind];

export enum AndroidAppLifecycleJobStatus {
  Pending = 'pending',
  Running = 'running',
}

@Entity({ name: 'android_device_lifecycle_jobs' })
@Index('android_device_lifecycle_jobs_device_unique', ['applicationId'], {
  unique: true,
})
export class AndroidAppLifecycleJob {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'deviceId' })
  applicationId!: string;

  @Column({ type: 'varchar' })
  kind!: AndroidAppLifecycleJobKind;

  @Column({ type: 'varchar', default: AndroidAppLifecycleJobStatus.Pending })
  status!: AndroidAppLifecycleJobStatus;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column({ type: 'text', nullable: true })
  payloadJson!: string | null;

  @Column({ type: 'text', nullable: true })
  lastError!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}

export type AndroidAppLifecycleReservation = Readonly<
  Pick<AndroidAppLifecycleJob, 'id' | 'applicationId' | 'kind'>
>;
