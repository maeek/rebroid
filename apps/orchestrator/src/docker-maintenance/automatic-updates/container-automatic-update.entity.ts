import type { AutomaticUpdateResult } from '@rebroid/core/contracts/docker-values';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** What is stored of a result. One that is not known follows from `updating`. */
type StoredResult = Exclude<AutomaticUpdateResult, 'uncertain'>;

/** Whether Rebroid updates a container by itself. It is found by its name, because every update gives it another id. */
@Entity({ name: 'container_automatic_updates' })
export class ContainerAutomaticUpdate {
  /** `local` for Rebroid's own. */
  @PrimaryColumn({ type: 'varchar' })
  hostId!: string;

  @PrimaryColumn({ type: 'varchar' })
  containerName!: string;

  /** As it was last seen, to find the container after it was renamed elsewhere. */
  @Column({ type: 'varchar' })
  containerId!: string;

  @Column({ type: 'boolean' })
  enabled!: boolean;

  @Column({ type: 'integer' })
  delayDays!: number;

  /** The newer image that waits until it is old enough. */
  @Column({ type: 'varchar', nullable: true })
  candidateDigest!: string | null;

  @Column({ type: 'datetime', nullable: true })
  candidateSeenAt!: Date | null;

  /** The image that was tried last and is not in use, which is not tried again. */
  @Column({ type: 'varchar', nullable: true })
  attemptedDigest!: string | null;

  @Column({ type: 'datetime', nullable: true })
  checkedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true })
  result!: StoredResult | null;

  @Column({ type: 'text', nullable: true })
  message!: string | null;
}
