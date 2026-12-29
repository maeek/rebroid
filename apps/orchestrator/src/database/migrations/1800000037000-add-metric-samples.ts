import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds what Rebroid's own host and its containers used. The samples of a
 * container belong to its name, so that they go on when it is made again.
 */
export class AddMetricSamples1800000037000 implements MigrationInterface {
  name = 'AddMetricSamples1800000037000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE host_metric_samples (
      subject varchar NOT NULL,
      at integer NOT NULL,
      cpuPercent real,
      memoryUsedBytes real,
      memoryTotalBytes real,
      load1 real,
      load5 real,
      load15 real,
      diskUsedBytes real,
      diskTotalBytes real,
      receivedBytesPerSecond real,
      sentBytesPerSecond real,
      cpuCelsius real,
      memoryCelsius real,
      diskCelsius real,
      gpuCelsius real,
      PRIMARY KEY (subject, at)
    ) WITHOUT ROWID`);
    await queryRunner.query(`CREATE TABLE container_metric_samples (
      subject varchar NOT NULL,
      at integer NOT NULL,
      cpuPercent real,
      memoryBytes real,
      memoryLimitBytes real,
      receivedBytesPerSecond real,
      sentBytesPerSecond real,
      readBytesPerSecond real,
      writtenBytesPerSecond real,
      PRIMARY KEY (subject, at)
    ) WITHOUT ROWID`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE container_metric_samples');
    await queryRunner.query('DROP TABLE host_metric_samples');
  }
}
