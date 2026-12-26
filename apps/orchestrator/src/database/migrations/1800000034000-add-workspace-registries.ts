import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the catalogues of images that administrators add by a link. */
export class AddWorkspaceRegistries1800000034000 implements MigrationInterface {
  name = 'AddWorkspaceRegistries1800000034000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE container_workspace_registries (
      id varchar PRIMARY KEY NOT NULL,
      url varchar NOT NULL UNIQUE,
      file text NOT NULL,
      refreshedAt datetime NOT NULL,
      createdAt datetime NOT NULL
    )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE container_workspace_registries');
  }
}
