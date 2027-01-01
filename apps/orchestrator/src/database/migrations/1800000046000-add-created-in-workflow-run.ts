import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keeps what the steps of a workflow run created, as JSON. It is written as soon
 * as web answers, so that the run page can still name it after a crash.
 */
export class AddCreatedInWorkflowRun1800000046000 implements MigrationInterface {
  name = 'AddCreatedInWorkflowRun1800000046000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE automation_runs ADD COLUMN createdJson text',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // An earlier release would take what has no machine for something on a virtual machine.
    for (const table of ['automation_triggers', 'workflow_webhook_listeners'])
      await queryRunner.query(
        `DELETE FROM ${table} WHERE targetHostId = 'no-machine'`,
      );
    const withoutMachine =
      "SELECT id FROM automation_runs WHERE targetHostId = 'no-machine'";
    await queryRunner.query(
      `DELETE FROM automation_run_events WHERE runId IN (${withoutMachine})`,
    );
    await queryRunner.query(
      `DELETE FROM automation_run_step_results WHERE runId IN (${withoutMachine})`,
    );
    await queryRunner.query(
      "DELETE FROM automation_runs WHERE targetHostId = 'no-machine'",
    );
    await queryRunner.query(
      'ALTER TABLE automation_runs DROP COLUMN createdJson',
    );
  }
}
