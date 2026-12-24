import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A container with a desktop or an app, which its owner uses in the console. */
@Entity({ name: 'container_workspaces' })
export class ContainerWorkspace {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar', nullable: true })
  ownerUserId!: string | null;

  @Column({ type: 'varchar' })
  name!: string;

  /** The id in the image catalog. */
  @Column({ type: 'varchar' })
  imageId!: string;

  /** What the last start used, until a newer catalog entry replaces it at the next start. */
  @Column({ type: 'varchar' })
  imageDigest!: string;

  @Column({ type: 'varchar' })
  selkiesVersion!: string;

  /** `running` from the admission of a start until the container is known to have stopped. It takes a place in every limit. */
  @Column({ type: 'varchar', default: 'stopped' })
  desiredState!: 'running' | 'stopped';

  /** The container of the last start, while Rebroid has not removed it. */
  @Column({ type: 'varchar', nullable: true })
  containerId!: string | null;

  /** The name of its network and of its container. */
  @Column({ type: 'varchar' })
  networkName!: string;

  /** The /28 of its network. No other workspace has it. */
  @Column({ type: 'varchar', unique: true })
  subnet!: string;

  @Column({ type: 'varchar' })
  address!: string;

  @Column({ type: 'varchar' })
  homeVolume!: string;

  @Column({ type: 'integer' })
  memoryMb!: number;

  @Column({ type: 'real' })
  cpus!: number;

  /** When somebody last watched it, or when it last started. */
  @Column({ type: 'datetime', nullable: true })
  lastViewedAt!: Date | null;

  /**
   * The change this workspace is in the middle of. One that no change in this
   * process holds was interrupted, so its container cannot be trusted.
   */
  @Column({ type: 'varchar', nullable: true })
  reservation!: string | null;

  @Column({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime' })
  updatedAt!: Date;
}
