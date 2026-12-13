import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBackupJobNotRestartedDevices1800000013000 implements MigrationInterface {
  name = 'AddBackupJobNotRestartedDevices1800000013000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE backup_jobs ADD COLUMN notRestartedDevicesJson text NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('backup_jobs', 'notRestartedDevicesJson');
  }
}
