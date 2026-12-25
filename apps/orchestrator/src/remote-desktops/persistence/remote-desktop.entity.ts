import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A computer that its owner uses in the console, and that Rebroid only connects to. */
@Entity({ name: 'remote_desktops' })
export class RemoteDesktop {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  ownerUserId!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'varchar' })
  protocol!: RemoteDesktopProtocol;

  /** A host name or an address, as typed. */
  @Column({ type: 'varchar' })
  host!: string;

  @Column({ type: 'integer' })
  port!: number;

  /** The fingerprint of the trusted certificate or host key, or null until a session used one. */
  @Column({ type: 'varchar', nullable: true })
  identity!: string | null;

  /** When a session last opened. */
  @Column({ type: 'datetime', nullable: true })
  lastOpenedAt!: Date | null;

  @Column({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime' })
  updatedAt!: Date;
}

/** Which computer it is. With another one of these, it is another computer. */
export type RemoteEndpoint = Pick<RemoteDesktop, 'host' | 'port' | 'protocol'>;

export const isSameEndpoint = (a: RemoteEndpoint, b: RemoteEndpoint) =>
  a.protocol === b.protocol && a.host === b.host && a.port === b.port;
