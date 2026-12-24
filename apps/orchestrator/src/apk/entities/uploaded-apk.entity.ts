import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { GooglePlayServicesVerdict } from '../types/google-play-services-analysis';

@Entity({ name: 'uploaded_apks' })
export class UploadedApk {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text', nullable: true })
  ownerUserId!: string | null;

  @Column({ type: 'boolean', default: false })
  isShared!: boolean;

  @Column()
  originalName!: string;

  @Column()
  sha256!: string;

  @Column({ type: 'integer' })
  sizeBytes!: number;

  @Column()
  filePath!: string;

  @Column({ type: 'text', nullable: true })
  extractedIconDataUrl!: string | null;

  @Column({ type: 'text', nullable: true })
  displayName!: string | null;

  @Column({ type: 'text', nullable: true })
  packageName!: string | null;

  @Column({ type: 'text', default: 'unknown' })
  googlePlayServicesVerdict!: GooglePlayServicesVerdict;

  @Column({ type: 'text', default: '[]' })
  googlePlayServicesEvidenceJson!: string;

  @Column({ type: 'integer', default: 1 })
  googlePlayServicesAnalysisVersion!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
