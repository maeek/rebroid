import type {
  GappsWorkflow,
  ImageBuildCacheState,
  ImageBuildKind,
  ImageBuildStatus,
} from '@rebroid/core/contracts/container-images';
import { Column, Entity } from 'typeorm';
import { ContainerImageBuildDefinition } from './container-image-build-definition';

@Entity({ name: 'container_image_build_jobs' })
export class ContainerImageBuildJob extends ContainerImageBuildDefinition {
  @Column({ type: 'text', nullable: true })
  recipeId!: string | null;

  @Column({ type: 'varchar', default: 'queued' })
  status!: ImageBuildStatus;

  @Column({ type: 'varchar', default: 'dockerfile_overlay' })
  buildKind!: ImageBuildKind;

  @Column({ type: 'simple-json', nullable: true })
  workflow!: GappsWorkflow | null;

  @Column({ default: 'queued' })
  phase!: string;

  @Column({ type: 'text', nullable: true })
  resolvedBaseDigest!: string | null;

  @Column({ type: 'text', nullable: true })
  mindTheGappsRevision!: string | null;

  @Column({ type: 'text', nullable: true })
  packageSha256!: string | null;

  @Column({ type: 'varchar', default: 'not_applicable' })
  cacheState!: ImageBuildCacheState;

  @Column({ type: 'simple-json', default: '{}' })
  validationResults!: Record<string, unknown>;

  @Column({ type: 'text', default: '' })
  logTail!: string;

  @Column({ type: 'text', nullable: true })
  imageId!: string | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @Column({ type: 'datetime', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  finishedAt!: Date | null;
}
