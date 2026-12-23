import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type {
  RuntimeImageGmsMode,
  RuntimeImageKind,
  RuntimeImageSignatureSpoofing,
} from '@rebroid/core/android/redroid-runtime';
import type { RuntimeImageMetadataRecord } from '../../contracts/docker-image-runtime-metadata.port';

@Entity({ name: 'container_image_runtime_metadata' })
export class ContainerImageRuntimeMetadata implements RuntimeImageMetadataRecord {
  @PrimaryColumn()
  imageRef!: string;

  @Column({ type: 'text', nullable: true })
  imageId!: string | null;

  @Column({ default: 'generic' })
  runtimeKind!: RuntimeImageKind;

  @Column({ type: 'text', nullable: true })
  androidVersion!: string | null;

  @Column({ type: 'text', nullable: true })
  architecture!: string | null;

  @Column({ default: 'none' })
  gmsMode!: RuntimeImageGmsMode;

  @Column({ default: 'not_applicable' })
  signatureSpoofing!: RuntimeImageSignatureSpoofing;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
