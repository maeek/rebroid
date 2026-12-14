import type { MigrationInterface, QueryRunner } from 'typeorm';

const runHistoryIndexes = (pattern: string) => [
  `CREATE INDEX automation_runs_owner_target_kind_created_idx ON automation_runs
   (ownerUserId, targetDeviceId, (automationId LIKE '${pattern}'), createdAt)`,
  `CREATE INDEX automation_runs_attachment_history_idx ON automation_runs
   (ownerUserId, targetDeviceId, targetAttachmentId, (automationId LIKE '${pattern}'), createdAt)
   WHERE targetAttachmentId IS NOT NULL`,
];

/**
 * Brings a v0.7.0 database to the v0.8.0 schema: backup jobs, egress gateways, Docker volume sizes,
 * the GApps build workflow, draft workflow runs, and run history indexes that cover single-step trials.
 */
export class AddV080Schema1800000010000 implements MigrationInterface {
  name = 'AddV080Schema1800000010000';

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

    await queryRunner.query(`CREATE TABLE egress_gateways (
      id varchar PRIMARY KEY NOT NULL,
      name text NOT NULL UNIQUE,
      sourceType varchar NOT NULL DEFAULT 'container'
        CHECK (sourceType IN ('container')),
      containerName text NOT NULL UNIQUE,
      lastContainerId text,
      egressNetworkName text NOT NULL,
      gatewayIp text,
      routeTableSlot integer NOT NULL UNIQUE,
      lastExitIp text,
      lastExitCountry text,
      lastTestedAt datetime,
      keepAttached boolean NOT NULL DEFAULT 0,
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    // No cascade: deleting a gateway is refused while a device still refers to it.
    await queryRunner.query(
      'ALTER TABLE android_devices ADD COLUMN egressGatewayId varchar NULL REFERENCES egress_gateways(id)',
    );
    await queryRunner.query(
      'ALTER TABLE android_devices ADD COLUMN networkIp text NULL',
    );
    await queryRunner.query(`CREATE TABLE automation_run_egress_restores (
      id varchar PRIMARY KEY NOT NULL,
      runId varchar NOT NULL,
      deviceId varchar NOT NULL,
      previousGatewayId varchar NULL,
      applied boolean NOT NULL DEFAULT 0,
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      appliedAt datetime NULL
    )`);
    await queryRunner.query(
      'CREATE INDEX automation_run_egress_restores_applied_run_idx ON automation_run_egress_restores(applied, runId)',
    );
    // A run keeps the first route it found for a device.
    await queryRunner.query(
      'CREATE UNIQUE INDEX automation_run_egress_restores_run_device_idx ON automation_run_egress_restores(runId, deviceId)',
    );

    await queryRunner.query(`CREATE TABLE docker_volume_sizes (
      volumeName varchar PRIMARY KEY NOT NULL,
      sizeBytes integer NOT NULL,
      measuredAt datetime NOT NULL
    )`);

    await queryRunner.query(
      'ALTER TABLE container_image_build_jobs ADD COLUMN workflow text',
    );

    // Marks workflow runs that tested unsaved editor changes instead of the saved workflow.
    await queryRunner.query(
      `ALTER TABLE automation_runs ADD COLUMN draft boolean NOT NULL DEFAULT 0`,
    );
    // Single-step trials join device-agent prompts as runs without a stored workflow, so the
    // per-device history indexes match every `ephemeral-` automation instead of the AI ones only.
    await this.replaceRunHistoryIndexes(queryRunner, 'ephemeral-%');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.replaceRunHistoryIndexes(queryRunner, 'ephemeral-ai-%');
    await queryRunner.query(`ALTER TABLE automation_runs DROP COLUMN draft`);
    await queryRunner.dropColumn('container_image_build_jobs', 'workflow');
    await queryRunner.query('DROP TABLE docker_volume_sizes');
    await queryRunner.query('DROP TABLE automation_run_egress_restores');
    // SQLite cannot drop a column that carries a foreign key, so TypeORM rebuilds the table.
    await queryRunner.dropColumns('android_devices', [
      'egressGatewayId',
      'networkIp',
    ]);
    await queryRunner.query('DROP TABLE egress_gateways');
    await queryRunner.query('DROP TABLE backup_jobs');
  }

  private async replaceRunHistoryIndexes(
    queryRunner: QueryRunner,
    pattern: string,
  ) {
    await queryRunner.query(
      'DROP INDEX IF EXISTS automation_runs_owner_target_kind_created_idx',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS automation_runs_attachment_history_idx',
    );
    for (const statement of runHistoryIndexes(pattern))
      await queryRunner.query(statement);
  }
}
