import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

/** A container with a desktop or an app, which its owner uses in the console. */
@Entity({ name: 'container_workspaces' })
@Unique(['hostId', 'subnet'])
export class ContainerWorkspace {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  /** `local`, or the host of an agent. A start may move a workspace without a kept home. */
  @Column({ type: 'varchar', default: 'local' })
  hostId!: string;

  @Column({ type: 'varchar', nullable: true })
  ownerUserId!: string | null;

  @Column({ type: 'varchar' })
  name!: string;

  /** A key of the machine colours, first that of its template. Null means the colour of the first letter of its name. No start changes it. */
  @Column({ type: 'varchar', nullable: true })
  color!: string | null;

  /** The template it starts from. That may be deleted since. */
  @Column({ type: 'varchar', nullable: true })
  templateId!: string | null;

  /** The id in the image catalog, or empty for an administrator's own image. */
  @Column({ type: 'varchar' })
  imageId!: string;

  /** The administrator's own image or one of an added registry, or null for one of this release. */
  @Column({ type: 'varchar', nullable: true })
  imageReference!: string | null;

  /** What the last start used, until a newer catalog entry replaces it at the next start. Empty when it is not known. */
  @Column({ type: 'varchar' })
  imageDigest!: string;

  /** Empty when the image does not say. */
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

  /** The /28 of its network. No other workspace on its host has it. */
  @Column({ type: 'varchar' })
  subnet!: string;

  @Column({ type: 'varchar' })
  address!: string;

  @Column({ type: 'varchar' })
  homeVolume!: string;

  /** Whether the home volume outlives a stop. It never changes, so that no edit of a template deletes a home. */
  @Column({ type: 'boolean' })
  keepHome!: boolean;

  /** Whether this run has a temporary home in place of the kept one. False once it stopped. */
  @Column({ type: 'boolean', default: false })
  cleanRun!: boolean;

  @Column({ type: 'integer' })
  memoryMb!: number;

  @Column({ type: 'real' })
  cpus!: number;

  /** It stops after this long without a viewer: 0 is never, and null follows the deployment. */
  @Column({ type: 'integer', nullable: true })
  idleMinutes!: number | null;

  /** Set for this workspace alone, in place of `idleMinutes`: 0 is never, and null is not set. No start changes it. */
  @Column({ type: 'integer', nullable: true })
  ownIdleMinutes!: number | null;

  @Column({ type: 'boolean' })
  clipboard!: boolean;

  @Column({ type: 'boolean' })
  uploads!: boolean;

  @Column({ type: 'boolean' })
  downloads!: boolean;

  @Column({ type: 'boolean' })
  allowInternet!: boolean;

  /** The local networks it may reach, as a JSON array. */
  @Column({ type: 'text' })
  allowCidrs!: string;

  /** Where its internet traffic goes through, or null for the server's own connection. */
  @Column({ type: 'varchar', nullable: true })
  egressGatewayId!: string | null;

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

/**
 * What a start copies from the template, so that an edit of the template
 * changes nothing about a container that runs.
 */
export type WorkspaceSnapshot = Pick<
  ContainerWorkspace,
  | 'allowCidrs'
  | 'allowInternet'
  | 'clipboard'
  | 'cpus'
  | 'downloads'
  | 'egressGatewayId'
  | 'idleMinutes'
  | 'imageDigest'
  | 'imageId'
  | 'imageReference'
  | 'memoryMb'
  | 'selkiesVersion'
  | 'uploads'
>;
