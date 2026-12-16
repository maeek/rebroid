import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the libvirt host registry: the local host now, remote hosts later. */
export class AddLibvirtHosts1800000011000 implements MigrationInterface {
  name = 'AddLibvirtHosts1800000011000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE libvirt_hosts (
      id varchar PRIMARY KEY NOT NULL,
      kind varchar NOT NULL CHECK (kind IN ('local','ssh')),
      name text NOT NULL,
      enabled boolean NOT NULL DEFAULT 1,
      poolSize integer NOT NULL DEFAULT 3 CHECK (poolSize BETWEEN 1 AND 4),
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE libvirt_hosts');
  }
}
