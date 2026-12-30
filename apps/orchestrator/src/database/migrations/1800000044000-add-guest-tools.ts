import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the disc images that administrators approved for the machines of a host. */
export class AddGuestTools1800000044000 implements MigrationInterface {
  name = 'AddGuestTools1800000044000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE virtual_machine_guest_tools (
      id varchar PRIMARY KEY NOT NULL,
      hostId varchar NOT NULL,
      poolUuid varchar NOT NULL,
      volume varchar NOT NULL,
      sourceUrl text,
      sha256 varchar,
      approvedByUserId varchar NOT NULL,
      createdAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(
      'CREATE UNIQUE INDEX virtual_machine_guest_tools_volume ON virtual_machine_guest_tools (hostId, poolUuid, volume)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE virtual_machine_guest_tools');
  }
}
