import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds what the virtual machines of Rebroid's own host used. The samples are
 * whole numbers, which take less space than fractions: `cpuPercent` counts
 * tenths, and the two of memory count MiB. `subject` is the number of a machine.
 */
export class AddMachineMetricSamples1800000045000 implements MigrationInterface {
  name = 'AddMachineMetricSamples1800000045000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE machine_metric_subjects (
      id integer PRIMARY KEY,
      uuid varchar NOT NULL UNIQUE
    )`);
    await queryRunner.query(`CREATE TABLE machine_metric_samples (
      subject integer NOT NULL,
      at integer NOT NULL,
      cpuPercent integer,
      memoryBytes integer,
      memoryTotalBytes integer,
      receivedBytesPerSecond integer,
      sentBytesPerSecond integer,
      readBytesPerSecond integer,
      writtenBytesPerSecond integer,
      PRIMARY KEY (subject, at)
    ) WITHOUT ROWID`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE machine_metric_samples');
    await queryRunner.query('DROP TABLE machine_metric_subjects');
  }
}
