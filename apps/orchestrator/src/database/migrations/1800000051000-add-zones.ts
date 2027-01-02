import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the zones, which say who may run machines on which agents. Until an
 * administrator changes it, one zone has every agent and every account.
 */
export class AddZones1800000051000 implements MigrationInterface {
  name = 'AddZones1800000051000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE zones (
      id varchar PRIMARY KEY NOT NULL,
      name varchar NOT NULL,
      enabled boolean NOT NULL,
      hostIds text NOT NULL,
      everyone boolean NOT NULL,
      userIds text NOT NULL,
      groupIds text NOT NULL
    )`);
    await queryRunner.query(`INSERT INTO zones
      SELECT 'default', 'Default', 1, json_group_array(id), 1, '[]', '[]'
      FROM (SELECT 'local' AS id UNION SELECT id FROM libvirt_hosts)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE zones');
  }
}
