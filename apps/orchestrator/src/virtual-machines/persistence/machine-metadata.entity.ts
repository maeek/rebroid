import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { RemoteDesktopOptions } from '@rebroid/core/contracts/remote-desktops';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';

/** A remote desktop that is linked to a machine. */
export interface StoredConnection {
  id: string;
  name: string;
  protocol: RemoteDesktopProtocol;
  /** The typed address. Null uses what the machine's host finds. */
  host: string | null;
  port: number;
  /** Filled in when the sign-in is asked for. Absent in rows from before it. */
  username?: string;
  /** Read with `readRemoteDesktopOptions`: rows from before an option have none. */
  options?: Partial<RemoteDesktopOptions>;
  /** The fingerprint of the certificate or host key it is trusted with. Null until a session used one. */
  identity: string | null;
  /** In ISO 8601. */
  createdAt: string;
}

/**
 * What Rebroid records about a libvirt machine, keyed by host and UUID so it
 * survives a rename or a redefine. A machine without a row has no owner, no
 * tags, no note, no display name, no icon, no colour, the default keyboard
 * layout, no RDP settings and no linked remote desktops.
 */
@Entity({ name: 'virtual_machine_metadata' })
export class MachineMetadata {
  @PrimaryColumn({ type: 'varchar' })
  hostId!: string;

  @PrimaryColumn({ type: 'varchar' })
  uuid!: string;

  @Index('virtual_machine_metadata_owner_idx')
  @Column({ type: 'varchar', nullable: true })
  ownerUserId!: string | null;

  @Column({ type: 'simple-json' })
  tags!: string[];

  @Column({ type: 'text' })
  note!: string;

  /** The layout of the guest's keyboard. Null means the default, `us`. */
  @Column({ type: 'varchar', nullable: true })
  keyboardLayout!: string | null;

  /** What the machine is called in Rebroid. Null means its libvirt name. */
  @Column({ type: 'varchar', nullable: true })
  displayName!: string | null;

  /** A key of the machine icon set. Null means the generic desktop icon. */
  @Column({ type: 'varchar', nullable: true })
  icon!: string | null;

  /** A key of the machine colours. Null means the colour of the first letter of its name. */
  @Column({ type: 'varchar', nullable: true })
  color!: string | null;

  /** The SHA-256 fingerprint, in lower-case hexadecimal, of the certificate the guest's RDP server is trusted with. Null until a session used one. */
  @Column({ type: 'varchar', nullable: true })
  rdpCertificate!: string | null;

  /** Where an administrator said the guest answers RDP. Null uses what the host finds. */
  @Column({ type: 'varchar', nullable: true })
  rdpAddress!: string | null;

  /** The remote desktops linked to the machine, oldest first. Null is none. */
  @Column({ type: 'simple-json', nullable: true })
  connections!: StoredConnection[] | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;

  /** The last time a live snapshot of the host showed the machine. */
  @Column({ type: 'datetime' })
  lastSeenAt!: Date;

  /** Time the machine has been missing from live snapshots. Reaching the grace period deletes the row. */
  @Column({ type: 'integer', default: 0 })
  unseenMs!: number;

  /** Until when `unseenMs` has been counted. */
  @Column({ type: 'datetime' })
  checkedAt!: Date;

  /** The template the machine was created from, kept to count a person's machines from it. */
  @Column({ type: 'varchar', nullable: true })
  templateId!: string | null;

  /** When the machine's host was removed. While set, the machine is for administrators only. The local host clears it when it is configured again. */
  @Column({ type: 'datetime', nullable: true })
  hostRemovedAt!: Date | null;
}
