import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

/**
 * A disc image in a host's storage that an administrator approved: whoever
 * can see a machine of the host may insert it into that machine.
 */
@Entity({ name: 'virtual_machine_guest_tools' })
@Index('virtual_machine_guest_tools_volume', ['hostId', 'poolUuid', 'volume'], {
  unique: true,
})
export class GuestToolsImage {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  hostId!: string;

  @Column({ type: 'varchar' })
  poolUuid!: string;

  @Column({ type: 'varchar' })
  volume!: string;

  /** Where Rebroid downloaded it from. Null for an image that was there. */
  @Column({ type: 'text', nullable: true })
  sourceUrl!: string | null;

  /** What the download hashed to. */
  @Column({ type: 'varchar', nullable: true })
  sha256!: string | null;

  @Column({ type: 'varchar' })
  approvedByUserId!: string;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;
}
