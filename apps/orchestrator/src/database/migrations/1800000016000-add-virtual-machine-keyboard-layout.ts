import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the keyboard layout of a machine's guest to what Rebroid records about
 * it. Null means the default layout. The value is not constrained here: the
 * list of layouts grows with the application, which validates it.
 */
export class AddVirtualMachineKeyboardLayout1800000016000 implements MigrationInterface {
  name = 'AddVirtualMachineKeyboardLayout1800000016000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN keyboardLayout varchar',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN keyboardLayout',
    );
  }
}
