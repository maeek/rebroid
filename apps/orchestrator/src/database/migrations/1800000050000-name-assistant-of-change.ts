import type { MigrationInterface, QueryRunner } from 'typeorm';

const tables = [
  'automations',
  'automation_triggers',
  'workflow_webhook_listeners',
];

/**
 * Keeps which AI assistants changed a workflow, schedule or webhook listener
 * last instead of only that one did, because each has limits of its own. Which
 * one it was so far is not known, so only the rules of the administrator apply
 * to those.
 */
export class NameAssistantOfChange1800000050000 implements MigrationInterface {
  name = 'NameAssistantOfChange1800000050000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of tables) {
      await queryRunner.query(
        `ALTER TABLE ${table} ADD COLUMN changedByAssistants text`,
      );
      await queryRunner.query(
        `UPDATE ${table} SET changedByAssistants = 'unknown' WHERE changedByAssistant = 1`,
      );
      await queryRunner.query(
        `ALTER TABLE ${table} DROP COLUMN changedByAssistant`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of tables) {
      await queryRunner.query(
        `ALTER TABLE ${table} ADD COLUMN changedByAssistant boolean NOT NULL DEFAULT 0`,
      );
      await queryRunner.query(
        `UPDATE ${table} SET changedByAssistant = 1 WHERE changedByAssistants IS NOT NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE ${table} DROP COLUMN changedByAssistants`,
      );
    }
  }
}
