import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a schedule run on a virtual machine: `targetKind` is `virtual-machine`,
 * `targetHostId` its libvirt host and `targetDeviceId` its UUID. A NULL kind is
 * a device, whose own kind is read when the schedule runs. Its host is empty,
 * as for a run.
 */
export class AddWorkflowTriggerTargetHost1800000023000 implements MigrationInterface {
  name = 'AddWorkflowTriggerTargetHost1800000023000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE automation_triggers ADD COLUMN targetKind varchar NULL',
    );
    await queryRunner.query(
      `ALTER TABLE automation_triggers ADD COLUMN targetHostId varchar NOT NULL DEFAULT ''`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The older version takes every target for a device.
    await queryRunner.query(
      'DELETE FROM automation_triggers WHERE targetKind IS NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE automation_triggers DROP COLUMN targetHostId',
    );
    await queryRunner.query(
      'ALTER TABLE automation_triggers DROP COLUMN targetKind',
    );
  }
}
