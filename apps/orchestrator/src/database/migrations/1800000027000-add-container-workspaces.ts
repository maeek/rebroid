import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the container workspaces. A reservation names the change that a
 * workspace is in the middle of; NULL lets the next one begin. Two workspaces
 * never share a subnet.
 */
export class AddContainerWorkspaces1800000027000 implements MigrationInterface {
  name = 'AddContainerWorkspaces1800000027000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE container_workspaces (
      id varchar PRIMARY KEY NOT NULL,
      ownerUserId varchar,
      name varchar NOT NULL,
      imageId varchar NOT NULL,
      imageDigest varchar NOT NULL,
      selkiesVersion varchar NOT NULL,
      desiredState varchar NOT NULL DEFAULT 'stopped' CHECK (desiredState IN ('running','stopped')),
      containerId varchar,
      networkName varchar NOT NULL,
      subnet varchar NOT NULL UNIQUE,
      address varchar NOT NULL,
      homeVolume varchar NOT NULL,
      memoryMb integer NOT NULL CHECK (memoryMb > 0),
      cpus real NOT NULL CHECK (cpus > 0),
      lastViewedAt datetime,
      reservation varchar,
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(
      'CREATE INDEX container_workspaces_owner ON container_workspaces (ownerUserId)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE container_workspaces');
  }
}
