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

  /** The AI assistants that changed it last, so its runs keep to their limits. Null when it was a person. */
  @Column({ type: 'text', nullable: true })
  changedByAssistants?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
