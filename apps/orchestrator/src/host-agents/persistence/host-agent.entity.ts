import { Column, Entity, PrimaryColumn } from 'typeorm';

/** What identifies the agent of a host that was given a token. Hashes only; the row goes with its host. */
@Entity({ name: 'host_agents' })
export class HostAgent {
  @PrimaryColumn({ type: 'varchar' })
  hostId!: string;

  /** The one key the host's agent connects with. */
  @Column({ type: 'text', nullable: true })
  keyHash!: string | null;

  @Column({ type: 'text', nullable: true, unique: true })
  enrolmentTokenHash!: string | null;

  @Column({ type: 'datetime', nullable: true })
  enrolmentExpiresAt!: Date | null;

  /** The key that used the open token. It becomes `keyHash` when it first connects. */
  @Column({ type: 'text', nullable: true })
  enrolmentKeyHash!: string | null;

  /** A JSON array with the names of what the agent serves. Null until one was connected. */
  @Column({ type: 'text', nullable: true })
  services!: string | null;
}
