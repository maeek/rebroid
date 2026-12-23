import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum AutomationLastStatus {
  NeverRun = 'never_run',
  Success = 'success',
  Failed = 'failed',
  Canceled = 'canceled',
  Running = 'running',
}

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

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
