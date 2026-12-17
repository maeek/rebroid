import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One virtual machine activity waiting for the web app's audit log. The
 * payload is the JSON of an `ActivityReport`; `id` is the delivery order.
 */
@Entity({ name: 'virtual_machine_activity_outbox' })
export class ActivityOutboxRow {
  @PrimaryGeneratedColumn('increment')
  id!: number;

  @Index('virtual_machine_activity_outbox_occurred_idx')
  @Column({ type: 'varchar' })
  occurredAt!: string;

  @Column({ type: 'text' })
  payload!: string;
}
