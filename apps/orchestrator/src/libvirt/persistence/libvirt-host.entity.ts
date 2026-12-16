import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { HostKind } from '../contracts/libvirt-host';

/**
 * A libvirt host Rebroid manages. The local host has the fixed id `local`
 * and is kept in step with deployment config; remote hosts add their own
 * columns in a later migration.
 */
@Entity({ name: 'libvirt_hosts' })
export class LibvirtHost {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  kind!: HostKind;

  @Column({ type: 'text' })
  name!: string;

  /** A disabled host keeps its record but gets no connections. */
  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  /** Call connections for this host, 1 to 4. The event connection is extra. */
  @Column({ type: 'integer', default: 3 })
  poolSize!: number;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
