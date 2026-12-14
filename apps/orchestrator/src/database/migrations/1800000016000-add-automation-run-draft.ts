import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Marks workflow runs that tested unsaved editor changes instead of the saved workflow. */
export class AddAutomationRunDraft1800000016000 implements MigrationInterface {
  name = 'AddAutomationRunDraft1800000016000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE automation_runs ADD COLUMN draft boolean NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE automation_runs DROP COLUMN draft`);
  }
}
