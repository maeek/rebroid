import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { HostKind } from '@rebroid/libvirt-adapter/contracts';

/**
 * A libvirt host Rebroid manages. The local host has the fixed id `local`
 * and, except for its name and colour, is kept in step with deployment config. Only an SSH host has the columns
 * from `address` to `keyAuthorized`.
 */
@Entity({ name: 'libvirt_hosts' })
export class LibvirtHost {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  kind!: HostKind;

  @Column({ type: 'text' })
  name!: string;

  /** The key of the colour that tells the host apart in the console. */
  @Column({ type: 'varchar', default: 'blue' })
  color!: string;

  /** A disabled host keeps its record but gets no connections. */
  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  /** Whether Rebroid uses the libvirt of an agent. Always true for another kind. */
  @Column({ type: 'boolean', default: true })
  virtualMachines!: boolean;

  /** Whether Rebroid uses the container engine of an agent that serves one. */
  @Column({ type: 'boolean', default: true })
  docker!: boolean;

  /** Whether remote desktops may connect from the host of an agent. Rebroid's own needs no switch. */
  @Column({ type: 'boolean', default: false })
  remoteDesktops!: boolean;

  /** Where Rebroid connects over SSH. */
  @Column({ type: 'text', nullable: true })
  address!: string | null;

  @Column({ type: 'integer', nullable: true })
  port!: number | null;

  @Column({ type: 'text', nullable: true })
  username!: string | null;

  /** `SHA256:...` of the host key the server must present; null until the first connect pins it. */
  @Column({ type: 'text', nullable: true })
  pinnedFingerprint!: string | null;

  /** The OpenSSH public key line, shown to the admin to install on the host. */
  @Column({ type: 'text', nullable: true })
  publicKey!: string | null;

  /** The Ed25519 private key sealed with the workflow keyring, as JSON. Never returned or logged. */
  @Column({ type: 'text', nullable: true })
  sealedPrivateKey!: string | null;

  /** A re-keyed pair that replaces the current one after the first successful connect with it. */
  @Column({ type: 'text', nullable: true })
  pendingPublicKey!: string | null;

  @Column({ type: 'text', nullable: true })
  pendingSealedPrivateKey!: string | null;

  /** True once the host has connected with its key. From then on the key is never returned. */
  @Column({ type: 'boolean', default: false })
  keyAuthorized!: boolean;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
