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
 * and is kept in step with deployment config; the remote columns are null on it.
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

  /** Remote (SSH) hosts only: where to connect. */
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
