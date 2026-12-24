import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'container_image_build_context_files' })
export class ContainerImageBuildContextFile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  originalName!: string;

  @Column()
  contextPath!: string;

  @Column()
  storedPath!: string;

  @Column({ type: 'integer' })
  sizeBytes!: number;

  @Column()
  sha256!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
