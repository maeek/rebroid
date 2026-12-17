import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds how Rebroid shows a machine to what it records about it: a display
 * name (null means the libvirt name) and an icon key (null means the generic
 * desktop icon). Neither is constrained here: the application trims and
 * bounds the name and validates the key against the icon set, which grows.
 */
export class AddVirtualMachineDisplayNameAndIcon1800000017000 implements MigrationInterface {
  name = 'AddVirtualMachineDisplayNameAndIcon1800000017000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN displayName varchar',
    );
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN icon varchar',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN icon',
    );
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN displayName',
    );
  }
}
