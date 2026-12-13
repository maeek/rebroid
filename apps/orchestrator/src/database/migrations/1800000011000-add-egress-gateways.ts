import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEgressGateways1800000011000 implements MigrationInterface {
  name = 'AddEgressGateways1800000011000';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE automation_run_egress_restores');
    // SQLite cannot drop a column that carries a foreign key, so TypeORM rebuilds the table.
    await queryRunner.dropColumns('android_devices', [
      'egressGatewayId',
      'networkIp',
    ]);
    await queryRunner.query('DROP TABLE egress_gateways');
  }
}
