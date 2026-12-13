import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * A device's egress gateway before a run switched it. The run puts it back on finish, on cancel and when an
 * interrupted run is recovered, then marks the record applied.
 */
@Entity({ name: 'automation_run_egress_restores' })
@Index('automation_run_egress_restores_applied_run_idx', ['applied', 'runId'])
@Index('automation_run_egress_restores_run_device_idx', ['runId', 'deviceId'], {
  unique: true,
})
export class AutomationRunEgressRestore {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  runId!: string;

  @Column({ type: 'varchar' })
  deviceId!: string;

  /** Null restores the device to Direct. */
  @Column({ type: 'varchar', nullable: true })
  previousGatewayId!: string | null;

  @Column({ type: 'boolean', default: false })
  applied!: boolean;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  appliedAt!: Date | null;
}
