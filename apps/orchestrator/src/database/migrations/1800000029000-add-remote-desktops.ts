import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the remote desktops that people save. The identity is the fingerprint
 * of the trusted certificate or host key, NULL until a session used one.
 */
export class AddRemoteDesktops1800000029000 implements MigrationInterface {
  name = 'AddRemoteDesktops1800000029000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE remote_desktops (
      id varchar PRIMARY KEY NOT NULL,
      ownerUserId varchar NOT NULL,
      name varchar NOT NULL,
      protocol varchar NOT NULL CHECK (protocol IN ('rdp','vnc','ssh')),
      host varchar NOT NULL,
      port integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
      identity varchar,
      lastOpenedAt datetime,
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(
      'CREATE INDEX remote_desktops_owner ON remote_desktops (ownerUserId)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE remote_desktops');
  }
}
