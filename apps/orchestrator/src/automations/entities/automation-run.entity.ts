/* oxlint-disable no-redeclare -- a type may share the name of its values */

import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VirtualColumn,
} from 'typeorm';

export const AutomationRunStatus = {
  Queued: 'queued',
  Running: 'running',
  Success: 'success',
  Failed: 'failed',
  Canceled: 'canceled',
} as const;
export type AutomationRunStatus =
  (typeof AutomationRunStatus)[keyof typeof AutomationRunStatus];

export const AutomationRunTrigger = {
  Manual: 'manual',
  Api: 'api',
  Schedule: 'schedule',
  Webhook: 'webhook',
} as const;
export type AutomationRunTrigger =
  (typeof AutomationRunTrigger)[keyof typeof AutomationRunTrigger];

export type AutomationRunTargetKind =
  | 'managed'
  | 'external'
  | 'virtual-machine'
  | 'container-workspace'
  | 'container'
  | 'none';

@Entity({ name: 'automation_runs' })
export class AutomationRun {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  automationId!: string;

  @Column({ type: 'varchar', nullable: true })
  apiTokenId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  webhookEndpointId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  webhookDeliveryId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  automationTriggerId!: string | null;

  /** The run that started this one in its step `parentStepId`. */
  @Column({ type: 'varchar', nullable: true })
  parentRunId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  parentStepId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  shortcutId?: string | null;

  @Column({ type: 'integer', nullable: true })
  shortcutRevision?: number | null;

  @Column({ type: 'varchar', nullable: true })
  invocationKey?: string | null;

  @Column({ type: 'varchar', nullable: true })
  shortcutRuntimeKey?: string | null;

  @Column({ type: 'text' })
  ownerUserId!: string;

  /** The id of a device, the UUID of a virtual machine on `targetHostId`, or the name of a container. Without a machine, the id of the workflow, or of this run when another one started it. */
  @Column()
  targetDeviceId!: string;

  /** The libvirt host of a virtual machine, `containerEngineHostId` or `noMachineHostId`. Empty for a device. */
  @Column({ type: 'varchar', default: '' })
  targetHostId?: string;

  @Column({ type: 'varchar', default: 'managed' })
  targetKind?: AutomationRunTargetKind;

  /** What admission verified: the attachment of an external device, or the id of a container. */
  @Column({ type: 'varchar', nullable: true })
  targetAttachmentId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  targetProfileMode!: string | null;

  @Column({ type: 'varchar', nullable: true })
  targetProfileName!: string | null;

  @Column({ type: 'varchar' })
  trigger!: AutomationRunTrigger;

  /** The run used unsaved editor changes instead of the saved workflow. */
  @Column({ type: 'boolean', default: false })
  draft?: boolean;

  @Column({ type: 'varchar', default: AutomationRunStatus.Queued })
  status!: AutomationRunStatus;

  @Column({ type: 'datetime', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt!: Date | null;

  @VirtualColumn({
    type: 'text',
    select: false,
    query: (alias) =>
      `SELECT COALESCE(json_group_array(json(result.resultJson)), '[]')
       FROM (SELECT resultJson FROM automation_run_step_results
             WHERE runId = ${alias}."id" ORDER BY sequence) result`,
  })
  stepResultsJson?: string;

  /** What its steps created, as `StoredCreated[]`. */
  @Column({ type: 'text', nullable: true })
  createdJson?: string | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @Column({ type: 'integer', nullable: false, default: 0 })
  lastEventSequence!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}

export type AutomationRunSummaryFields = Pick<
  AutomationRun,
  | 'id'
  | 'automationId'
  | 'targetDeviceId'
  | 'targetHostId'
  | 'targetKind'
  | 'targetAttachmentId'
  | 'targetProfileMode'
  | 'targetProfileName'
  | 'trigger'
  | 'draft'
  | 'status'
  | 'startedAt'
  | 'completedAt'
  | 'error'
  | 'createdAt'
>;
