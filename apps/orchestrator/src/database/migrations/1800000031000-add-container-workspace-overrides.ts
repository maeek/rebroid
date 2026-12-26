import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets one run of a container workspace leave out its saved home, and gives a
 * workspace an idle limit of its own. A template either keeps homes or does
 * not: one that left it to the user keeps them, and the user can still ask for
 * a container that does not. Containers stay as they were made.
 */
export class AddContainerWorkspaceOverrides1800000031000 implements MigrationInterface {
  name = 'AddContainerWorkspaceOverrides1800000031000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE container_workspaces ADD COLUMN cleanRun boolean NOT NULL DEFAULT 0 CHECK (cleanRun IN (0,1))',
    );
    await queryRunner.query(
      'ALTER TABLE container_workspaces ADD COLUMN ownIdleMinutes integer CHECK (ownIdleMinutes IS NULL OR ownIdleMinutes >= 0)',
    );
    await queryRunner.query(
      `UPDATE container_workspace_templates SET home = 'kept' WHERE home = 'user-choice'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE container_workspaces DROP COLUMN ownIdleMinutes',
    );
    await queryRunner.query(
      'ALTER TABLE container_workspaces DROP COLUMN cleanRun',
    );
  }
}
