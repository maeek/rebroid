import type { MigrationInterface, QueryRunner } from 'typeorm';

const indexes = (pattern: string) => [
  `CREATE INDEX automation_runs_owner_target_kind_created_idx ON automation_runs
   (ownerUserId, targetDeviceId, (automationId LIKE '${pattern}'), createdAt)`,
  `CREATE INDEX automation_runs_attachment_history_idx ON automation_runs
   (ownerUserId, targetDeviceId, targetAttachmentId, (automationId LIKE '${pattern}'), createdAt)
   WHERE targetAttachmentId IS NOT NULL`,
];

/**
 * Single-step trials join device-agent prompts as runs without a stored workflow. The per-device history
 * indexes key on that run kind, so they now match every `ephemeral-` automation instead of the AI ones only.
 */
export class IndexAdHocStepRuns1800000017000 implements MigrationInterface {
  name = 'IndexAdHocStepRuns1800000017000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.replace(queryRunner, 'ephemeral-%');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.replace(queryRunner, 'ephemeral-ai-%');
  }

  private async replace(queryRunner: QueryRunner, pattern: string) {
    await queryRunner.query(
      'DROP INDEX IF EXISTS automation_runs_owner_target_kind_created_idx',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS automation_runs_attachment_history_idx',
    );
    for (const statement of indexes(pattern))
      await queryRunner.query(statement);
  }
}
