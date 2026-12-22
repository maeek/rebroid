import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** The authority that signs the certificates of the agents. There is one while a host was given a token. */
@Entity({ name: 'agent_authority' })
export class AgentAuthority {
  @PrimaryColumn({ type: 'integer' })
  id!: number;

  /** PEM. */
  @Column({ type: 'text' })
  certificate!: string;

  /** JSON of a `SealedSecret`. */
  @Column({ type: 'text' })
  sealedPrivateKey!: string;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;
}
