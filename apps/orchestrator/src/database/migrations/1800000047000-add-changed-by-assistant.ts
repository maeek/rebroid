import type { MigrationInterface, QueryRunner } from 'typeorm';

const tables = [
  'automations',
  'automation_triggers',
  'workflow_webhook_listeners',
];

/**
 * Marks the workflows, schedules and webhook listeners that an AI assistant
 * changed last. Their runs keep to the rules for assistants until a person saves
 * them in the console.
 */
export class AddChangedByAssistant1800000047000 implements MigrationInterface {
  name = 'AddChangedByAssistant1800000047000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of tables)
      await queryRunner.query(
        `ALTER TABLE ${table} ADD COLUMN changedByAssistant boolean NOT NULL DEFAULT 0`,
      );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of tables)
      await queryRunner.query(
        `ALTER TABLE ${table} DROP COLUMN changedByAssistant`,
      );
  }
}
