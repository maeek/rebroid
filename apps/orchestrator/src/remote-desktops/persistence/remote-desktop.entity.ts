import { localHostId } from '@rebroid/core/contracts/host-values';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type { RemoteDesktopOptions } from '@rebroid/core/contracts/remote-desktops';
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

  /** A key of the machine colours. Null means the colour of the first letter of its name. */
  @Column({ type: 'varchar', nullable: true })
  color!: string | null;

  /** The host that connects: Rebroid's own, or that of an agent. */
  @Column({ type: 'varchar', default: localHostId })
  hostId!: string;

  @Column({ type: 'varchar' })
  protocol!: RemoteDesktopProtocol;

  /** A host name or an address, as typed. */
  @Column({ type: 'varchar' })
  host!: string;

  @Column({ type: 'integer' })
  port!: number;

  /** Filled in when the sign-in is asked for. May be empty. */
  @Column({ type: 'varchar' })
  username!: string;

  /** Read with `readRemoteDesktopOptions`: rows from before an option have none. */
  @Column({ type: 'simple-json' })
  options!: Partial<RemoteDesktopOptions>;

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
export type RemoteEndpoint = Pick<
  RemoteDesktop,
  'host' | 'hostId' | 'port' | 'protocol'
>;

export const isSameEndpoint = (a: RemoteEndpoint, b: RemoteEndpoint) =>
  a.hostId === b.hostId &&
  a.protocol === b.protocol &&
  a.host === b.host &&
  a.port === b.port;
