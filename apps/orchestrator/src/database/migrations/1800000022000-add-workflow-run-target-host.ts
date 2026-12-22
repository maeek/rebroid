import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a workflow run work on a virtual machine: `targetHostId` is its libvirt
 * host, `targetDeviceId` its UUID and `targetKind` is `virtual-machine`. A
 * device has an empty host, and not NULL: a unique index treats NULLs as
 * different, and a target has at most one active run.
 */
export class AddWorkflowRunTargetHost1800000022000 implements MigrationInterface {
  name = 'AddWorkflowRunTargetHost1800000022000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE automation_runs ADD COLUMN targetHostId varchar NOT NULL DEFAULT ''`,
    );
    await queryRunner.query('DROP INDEX automation_runs_active_target_unique');
    await queryRunner.query(
      `CREATE UNIQUE INDEX automation_runs_active_target_unique
       ON automation_runs (targetHostId, targetDeviceId)
       WHERE status IN ('queued', 'running')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The older version takes every target for a device. The run's events and results go with it.
    await queryRunner.query(
      `DELETE FROM automation_runs WHERE targetKind = 'virtual-machine'`,
    );
    await queryRunner.query('DROP INDEX automation_runs_active_target_unique');
    await queryRunner.query(
      'ALTER TABLE automation_runs DROP COLUMN targetHostId',
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "automation_runs_active_target_unique" ON "automation_runs" ("targetDeviceId") WHERE status IN ('queued', 'running')`,
    );
  }
}
