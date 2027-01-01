/* oxlint-disable no-redeclare -- a type may share the name of its values */

import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const AutomationLastStatus = {
  NeverRun: 'never_run',
  Success: 'success',
  Failed: 'failed',
  Canceled: 'canceled',
  Running: 'running',
} as const;
export type AutomationLastStatus =
  (typeof AutomationLastStatus)[keyof typeof AutomationLastStatus];

@Entity({ name: 'automations' })
export class Automation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text' })
  ownerUserId!: string;

  @Column()
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text' })
  definitionJson!: string;

  @Column({ type: 'text', default: '{}' })
  inputSecretsJson?: string;

  @Column({ type: 'integer', default: 0 })
  inputRevision?: number;

  /** An AI assistant changed it last, so its runs keep to the rules for assistants. */
  @Column({ type: 'boolean', default: false })
  changedByAssistant?: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
