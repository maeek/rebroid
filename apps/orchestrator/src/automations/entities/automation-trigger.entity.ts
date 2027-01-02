/* oxlint-disable no-redeclare -- a type may share the name of its values */

import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const AutomationTriggerType = {
  Schedule: 'schedule',
} as const;
export type AutomationTriggerType =
  (typeof AutomationTriggerType)[keyof typeof AutomationTriggerType];

export const AutomationStartPolicy = {
  RequireRunning: 'require-running',
  StartIfNeeded: 'start-if-needed',
} as const;
export type AutomationStartPolicy =
  (typeof AutomationStartPolicy)[keyof typeof AutomationStartPolicy];

@Entity({ name: 'automation_triggers' })
export class AutomationTrigger {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text' })
  ownerUserId!: string;

  @Column()
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column()
  automationId!: string;

  /** The id of a device, the UUID of a virtual machine on `targetHostId`, the id of a container workspace, or the name of a container. */
  @Column()
  targetDeviceId!: string;

  /** Null without a machine, which `noMachineHostId` tells apart, and for a device: whether it is managed or external is read when the trigger runs. */
  @Column({ type: 'varchar', nullable: true })
  targetKind!: 'virtual-machine' | 'container-workspace' | 'container' | null;

  /** The libvirt host of a virtual machine, or the fixed host of the other kinds. Empty for a device. */
  @Column({ type: 'varchar', default: '' })
  targetHostId!: string;

  @Column({ type: 'varchar', nullable: true })
  profileMode!: string | null;

  @Column({ type: 'varchar', nullable: true })
  profileName!: string | null;

  @Column({ default: true })
  enabled!: boolean;

  @Column({ type: 'text', default: '[]' })
  tagsJson!: string;

  @Column({ type: 'varchar' })
  triggerType!: AutomationTriggerType;

  @Column({ type: 'text' })
  triggerConfigJson!: string;

  @Column({ type: 'datetime', nullable: true })
  nextRunAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastEnqueueFailureAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  lastEnqueueError!: string | null;

  @Column({ type: 'text', default: '{}' })
  inputSecretsJson?: string;
  @Column({ type: 'integer', default: 0 })
  inputRevision?: number;

  /** The AI assistants that changed it last, so its runs keep to their limits. Null when it was a person. */
  @Column({ type: 'text', nullable: true })
  changedByAssistants?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
