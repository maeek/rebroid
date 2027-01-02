import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Keeps the measured volume sizes of every Docker host. Those that there are came from Rebroid's own. */
export class AddVolumeSizeHosts1800000053000 implements MigrationInterface {
  name = 'AddVolumeSizeHosts1800000053000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE docker_volume_sizes_next (
      hostId varchar NOT NULL,
      volumeName varchar NOT NULL,
      sizeBytes integer NOT NULL,
      measuredAt datetime NOT NULL,
      PRIMARY KEY (hostId, volumeName)
    )`);
    await queryRunner.query(
      `INSERT INTO docker_volume_sizes_next (hostId, volumeName, sizeBytes, measuredAt)
       SELECT 'local', volumeName, sizeBytes, measuredAt FROM docker_volume_sizes`,
    );
    await queryRunner.query('DROP TABLE docker_volume_sizes');
    await queryRunner.query(
      'ALTER TABLE docker_volume_sizes_next RENAME TO docker_volume_sizes',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE docker_volume_sizes_previous (
      volumeName varchar PRIMARY KEY NOT NULL,
      sizeBytes integer NOT NULL,
      measuredAt datetime NOT NULL
    )`);
    await queryRunner.query(
      `INSERT INTO docker_volume_sizes_previous (volumeName, sizeBytes, measuredAt)
       SELECT volumeName, sizeBytes, measuredAt FROM docker_volume_sizes WHERE hostId = 'local'`,
    );
    await queryRunner.query('DROP TABLE docker_volume_sizes');
    await queryRunner.query(
      'ALTER TABLE docker_volume_sizes_previous RENAME TO docker_volume_sizes',
    );
  }
}
