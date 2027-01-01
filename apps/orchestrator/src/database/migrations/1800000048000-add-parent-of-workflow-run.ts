import type { MigrationInterface, QueryRunner } from 'typeorm';

const historyIndex = `CREATE INDEX automation_runs_owner_kind_started_idx ON automation_runs
   (ownerUserId, (automationId LIKE 'ephemeral-%'), julianday(coalesce(startedAt, createdAt)))`;

/**
 * Lets a step of a workflow run start runs of its own: on each machine of a
 * block, or of another workflow. The history leaves those out, and its index
 * does too.
 */
export class AddParentOfWorkflowRun1800000048000 implements MigrationInterface {
  name = 'AddParentOfWorkflowRun1800000048000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const column of ['parentRunId', 'parentStepId'])
      await queryRunner.query(
        `ALTER TABLE automation_runs ADD COLUMN ${column} varchar`,
      );
    await queryRunner.query(
      `CREATE INDEX automation_runs_parent_idx ON automation_runs (parentRunId)
       WHERE parentRunId IS NOT NULL`,
    );
    await queryRunner.query(
      'DROP INDEX automation_runs_owner_kind_started_idx',
    );
    await queryRunner.query(`${historyIndex} WHERE parentRunId IS NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX automation_runs_owner_kind_started_idx',
    );
    await queryRunner.query('DROP INDEX automation_runs_parent_idx');
    for (const column of ['parentStepId', 'parentRunId'])
      await queryRunner.query(
        `ALTER TABLE automation_runs DROP COLUMN ${column}`,
      );
    await queryRunner.query(historyIndex);
  }
}
