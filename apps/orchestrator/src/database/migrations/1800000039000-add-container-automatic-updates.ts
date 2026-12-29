import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds which containers Rebroid updates by itself, and what came of it. */
export class AddContainerAutomaticUpdates1800000039000 implements MigrationInterface {
  name = 'AddContainerAutomaticUpdates1800000039000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE container_automatic_updates (
      hostId varchar NOT NULL,
      containerName varchar NOT NULL,
      containerId varchar NOT NULL,
      enabled boolean NOT NULL,
      delayDays integer NOT NULL,
      candidateDigest varchar,
      candidateSeenAt datetime,
      attemptedDigest varchar,
      checkedAt datetime,
      result varchar,
      message text,
      PRIMARY KEY (hostId, containerName)
    )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE container_automatic_updates');
  }
}
