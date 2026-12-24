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

  @Column({ default: 'redroid' })
  runtimeKind!: RuntimeImageKind;

  @Column({ type: 'text', nullable: true })
  androidVersion!: string | null;

  @Column({ type: 'text', nullable: true })
  architecture!: string | null;

  @Column({ default: 'microg' })
  gmsMode!: RuntimeImageGmsMode;

  @Column({ default: 'external_required' })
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
