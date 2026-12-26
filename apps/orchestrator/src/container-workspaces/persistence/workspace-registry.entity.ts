import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A catalogue of images that an administrator added by its link. */
@Entity({ name: 'container_workspace_registries' })
export class WorkspaceRegistryRow {
  /** Short, because it stands before the id of each image in the templates. */
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar', unique: true })
  url!: string;

  /** The file as Rebroid last read it, as JSON. */
  @Column({ type: 'text' })
  file!: string;

  @Column({ type: 'datetime' })
  refreshedAt!: Date;

  @Column({ type: 'datetime' })
  createdAt!: Date;
}
