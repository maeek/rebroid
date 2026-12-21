import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * An administrator's recipe for new machines on one host. People who may
 * create machines but are not administrators create them only from enabled
 * templates. `recipe` is a `MachineRecipe` as JSON, read through
 * `parseRecipe` so a stored value from an older release is checked again.
 */
@Entity({ name: 'virtual_machine_templates' })
export class MachineTemplate {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'text', default: '' })
  description!: string;

  @Column({ type: 'varchar' })
  hostId!: string;

  @Column({ type: 'text' })
  recipe!: string;

  /** How many machines from this template one person may keep; null for no limit. */
  @Column({ type: 'integer', nullable: true })
  maxPerUser!: number | null;

  /** Whether people who are not administrators can use it. */
  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
