import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets remote desktops connect from the host of an agent. An administrator
 * turns that on for each agent, and every remote desktop that there is
 * connects from Rebroid's own host as before.
 */
export class AddRemoteDesktopHosts1800000052000 implements MigrationInterface {
  name = 'AddRemoteDesktopHosts1800000052000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts ADD COLUMN remoteDesktops boolean NOT NULL DEFAULT 0',
    );
    await queryRunner.query(
      `ALTER TABLE remote_desktops ADD COLUMN hostId varchar NOT NULL DEFAULT 'local'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE remote_desktops DROP COLUMN hostId');
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts DROP COLUMN remoteDesktops',
    );
  }
}
