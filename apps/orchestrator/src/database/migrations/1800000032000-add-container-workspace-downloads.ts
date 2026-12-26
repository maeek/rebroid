import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Says of each container workspace whether files can be taken out of it. Until now one that took files is one that gives them. */
export class AddContainerWorkspaceDownloads1800000032000 implements MigrationInterface {
  name = 'AddContainerWorkspaceDownloads1800000032000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE container_workspaces ADD COLUMN downloads boolean NOT NULL DEFAULT 1 CHECK (downloads IN (0,1))',
    );
    await queryRunner.query(
      'UPDATE container_workspaces SET downloads = uploads',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE container_workspaces DROP COLUMN downloads',
    );
  }
}
