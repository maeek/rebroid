import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDockerVolumeSizes1800000012000 implements MigrationInterface {
  name = 'AddDockerVolumeSizes1800000012000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Unreleased dev builds created this table in the initial migration.
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS docker_volume_sizes (
      volumeName varchar PRIMARY KEY NOT NULL,
      sizeBytes integer NOT NULL,
      measuredAt datetime NOT NULL
    )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE docker_volume_sizes');
  }
}
