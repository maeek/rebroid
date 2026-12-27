import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keeps the workflow runs of an account in the order the run history shows them, so a page of it
 * does not sort every run. SQLite uses the index only for a query with the same expressions.
 */
export class AddWorkflowRunHistoryIndex1800000036000 implements MigrationInterface {
  name = 'AddWorkflowRunHistoryIndex1800000036000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX automation_runs_owner_kind_started_idx ON automation_runs
       (ownerUserId, (automationId LIKE 'ephemeral-%'), julianday(coalesce(startedAt, createdAt)))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX automation_runs_owner_kind_started_idx',
    );
  }
}
