import {
  Column,
  CreateDateColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type {
  RuntimeImageGmsMode,
  RuntimeImageKind,
  RuntimeImageSignatureSpoofing,
} from '@rebroid/core/android/redroid-runtime';

export abstract class ContainerImageBuildDefinition {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  targetImage!: string;

  @Column()
  baseImage!: string;

  @Column({ type: 'varchar', default: 'redroid' })
  runtimeKind!: RuntimeImageKind;

  @Column({ type: 'text', nullable: true })
  androidVersion!: string | null;

  @Column({ type: 'text', nullable: true })
  architecture!: string | null;

  @Column({ type: 'varchar', default: 'microg' })
  gmsMode!: RuntimeImageGmsMode;

  @Column({ type: 'varchar', default: 'external_required' })
  signatureSpoofing!: RuntimeImageSignatureSpoofing;

  @Column({ type: 'text' })
  dockerfile!: string;

  @Column({ type: 'text', default: '[]' })
  contextFileIdsJson!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
