import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keeps the remote desktops that are linked to a machine as a JSON array, each
 * with the certificate or host key it is trusted with. NULL is none.
 */
export class AddVirtualMachineConnections1800000030000 implements MigrationInterface {
  name = 'AddVirtualMachineConnections1800000030000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN connections text',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN connections',
    );
  }
}
