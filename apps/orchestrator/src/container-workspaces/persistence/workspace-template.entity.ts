import type {
  WorkspaceAudience,
  WorkspaceHomeMode,
} from '@rebroid/core/contracts/container-workspace-values';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** What administrators set for the containers that accounts start from it. */
@Entity({ name: 'container_workspace_templates' })
export class WorkspaceTemplate {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  name!: string;

  /** A key of the machine colours, which new containers take over. Null means the colour of the first letter of their name. */
  @Column({ type: 'varchar', nullable: true })
  color!: string | null;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'boolean' })
  enabled!: boolean;

  /** The id in the image catalog, or null for an image of the administrator's own. */
  @Column({ type: 'varchar', nullable: true })
  imageId!: string | null;

  /** The administrator's own image, or null for one of the catalog. */
  @Column({ type: 'varchar', nullable: true })
  imageReference!: string | null;

  @Column({ type: 'varchar' })
  home!: WorkspaceHomeMode;

  @Column({ type: 'integer' })
  containersPerUser!: number;

  @Column({ type: 'varchar' })
  audience!: WorkspaceAudience;

  /** The account groups of `groups`. Rebroid's web service keeps them, so one may be gone. */
  @Column({ type: 'simple-json' })
  groupIds!: string[];

  /** The hosts its containers may run on. Null is every one, also of agents that come later. One may be gone. */
  @Column({ type: 'simple-json', nullable: true })
  hostIds!: string[] | null;

  /** Beside the settings, so that a gateway in use cannot be deleted. */
  @Column({ type: 'varchar', nullable: true })
  egressGatewayId!: string | null;

  /** The rest as JSON, which `settingsOf` reads. */
  @Column({ type: 'text' })
  settings!: string;

  /** The environment variables sealed with the orchestrator keyring, as JSON, or null without any. Never logged. */
  @Column({ type: 'text', nullable: true })
  sealedEnvironment!: string | null;

  @Column({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime' })
  updatedAt!: Date;
}
