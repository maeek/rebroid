import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGappsWorkflow1800000014000 implements MigrationInterface {
  name = 'AddGappsWorkflow1800000014000';

  async up(queryRunner: QueryRunner) {
    await queryRunner.query(
      'ALTER TABLE container_image_build_jobs ADD COLUMN workflow text',
    );
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.dropColumn('container_image_build_jobs', 'workflow');
  }
}
