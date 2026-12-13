import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The last measured size of a Docker volume, kept across restarts. */
@Entity({ name: 'docker_volume_sizes' })
export class DockerVolumeSize {
  @PrimaryColumn({ type: 'varchar' })
  volumeName!: string;

  @Column({ type: 'integer' })
  sizeBytes!: number;

  @Column({ type: 'datetime' })
  measuredAt!: Date;
}
