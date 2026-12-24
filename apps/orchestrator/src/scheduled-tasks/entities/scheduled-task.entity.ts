/* oxlint-disable no-redeclare -- a type may share the name of its values */
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Action types that shipped with the scheduler. Stored types are plain strings
 * and each owning module registers its own, so this list is not exhaustive.
 * @public
 */
export const ScheduledTaskActionType = {
  CleanOrphanedApkFiles: 'clean_orphaned_apk_files',
  PruneImages: 'prune_images',
  PruneContainers: 'prune_containers',
  PruneNetworks: 'prune_networks',
  PruneVolumes: 'prune_volumes',
  PruneAll: 'prune_all',
  CleanRuntimeLogs: 'clean_runtime_logs',
  CleanWorkflowHistory: 'clean_workflow_history',
  CleanInterruptedImageBuilds: 'clean_interrupted_image_builds',
  CleanImageBuildHistory: 'clean_image_build_history',
  MeasureVolumeSizes: 'measure_volume_sizes',
} as const;
/** @public */
export type ScheduledTaskActionType =
  (typeof ScheduledTaskActionType)[keyof typeof ScheduledTaskActionType];

export const ScheduledTaskLastStatus = {
  NeverRun: 'never_run',
  Success: 'success',
  Failed: 'failed',
} as const;
export type ScheduledTaskLastStatus =
  (typeof ScheduledTaskLastStatus)[keyof typeof ScheduledTaskLastStatus];

export const ScheduledTaskKind = {
  Predefined: 'predefined',
  Custom: 'custom',
} as const;
export type ScheduledTaskKind =
  (typeof ScheduledTaskKind)[keyof typeof ScheduledTaskKind];

@Entity({ name: 'scheduled_tasks' })
export class ScheduledTask {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ default: true })
  enabled!: boolean;

  @Column({ type: 'varchar', default: ScheduledTaskKind.Custom })
  kind!: ScheduledTaskKind;

  @Column({ type: 'varchar', nullable: true })
  predefinedKey!: string | null;

  @Column()
  cronExpression!: string;

  @Column()
  actionType!: string;

  @Column({ type: 'text', nullable: true })
  payloadJson!: string | null;

  @Column({ type: 'datetime', nullable: true })
  lastRunAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  nextRunAt!: Date | null;

  @Column({ type: 'varchar', default: ScheduledTaskLastStatus.NeverRun })
  lastStatus!: ScheduledTaskLastStatus;

  @Column({ type: 'text', nullable: true })
  lastError!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
