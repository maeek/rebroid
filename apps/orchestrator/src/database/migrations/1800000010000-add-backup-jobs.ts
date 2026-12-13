import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBackupJobs1800000010000 implements MigrationInterface {
  name = 'AddBackupJobs1800000010000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE backup_jobs (
      id varchar PRIMARY KEY NOT NULL,
      ownerUserId text NOT NULL,
      ownerLabel text NOT NULL,
      optionsJson text NOT NULL,
      status varchar NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued','running','completed','failed','cancelled')),
      phase varchar NOT NULL DEFAULT 'awaiting_web_snapshot',
      bytesWritten integer NOT NULL DEFAULT 0,
      estimatedBytes integer,
      fileName text,
      error text,
      stoppedDeviceIdsJson text NOT NULL DEFAULT '[]',
      skippedDevicesJson text NOT NULL DEFAULT '[]',
      notRestartedDevicesJson text NOT NULL DEFAULT '[]',
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      startedAt datetime,
      completedAt datetime,
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(
      'CREATE INDEX backup_jobs_created_idx ON backup_jobs(createdAt)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE backup_jobs');
  }
}
