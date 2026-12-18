import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records when the host of a machine was removed. A machine whose host was
 * removed keeps its row for the grace period but is for administrators only
 * until the host is added again.
 */
export class AddVirtualMachineHostRemoved1800000018000 implements MigrationInterface {
  name = 'AddVirtualMachineHostRemoved1800000018000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN hostRemovedAt datetime',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN hostRemovedAt',
    );
  }
}
