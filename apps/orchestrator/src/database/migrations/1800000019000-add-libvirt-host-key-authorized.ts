import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records whether a remote host has ever connected with its key. Once it has,
 * the key is no longer returned to the UI. Hosts that exist before this
 * migration start unmarked and are marked by their next successful connect.
 */
export class AddLibvirtHostKeyAuthorized1800000019000 implements MigrationInterface {
  name = 'AddLibvirtHostKeyAuthorized1800000019000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts ADD COLUMN keyAuthorized boolean NOT NULL DEFAULT 0',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts DROP COLUMN keyAuthorized',
    );
  }
}
