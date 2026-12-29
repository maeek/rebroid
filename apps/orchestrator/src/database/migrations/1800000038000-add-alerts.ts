import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the alerts, the rules that were changed, where alerts are sent and what is still to be sent. */
export class AddAlerts1800000038000 implements MigrationInterface {
  name = 'AddAlerts1800000038000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE alerts (
      id varchar PRIMARY KEY NOT NULL,
      kind varchar NOT NULL,
      hostId varchar NOT NULL,
      hostName varchar,
      target varchar NOT NULL,
      targetId varchar,
      reason varchar,
      value real,
      limitValue real,
      minutes integer,
      startedAt datetime NOT NULL,
      endedAt datetime
    )`);
    await queryRunner.query(
      'CREATE UNIQUE INDEX alerts_open ON alerts (kind, hostId, target) WHERE endedAt IS NULL',
    );
    await queryRunner.query('CREATE INDEX alerts_ended ON alerts (endedAt)');
    await queryRunner.query(`CREATE TABLE alert_rules (
      kind varchar PRIMARY KEY NOT NULL,
      enabled boolean NOT NULL,
      limitValue real,
      minutes integer
    )`);
    await queryRunner.query(`CREATE TABLE alert_destinations (
      id varchar PRIMARY KEY NOT NULL,
      name varchar NOT NULL,
      type varchar NOT NULL,
      enabled boolean NOT NULL,
      server varchar NOT NULL,
      sealedTarget text NOT NULL,
      lastSentAt datetime,
      problem varchar,
      problemStatus integer,
      createdAt datetime NOT NULL
    )`);
    await queryRunner.query(`CREATE TABLE alert_messages (
      alertId varchar NOT NULL REFERENCES alerts (id) ON DELETE CASCADE,
      destinationId varchar NOT NULL REFERENCES alert_destinations (id) ON DELETE CASCADE,
      event varchar NOT NULL CHECK (event IN ('started','ended')),
      attempts integer NOT NULL,
      nextAttemptAt datetime NOT NULL,
      PRIMARY KEY (alertId, destinationId, event)
    )`);
    await queryRunner.query(
      'CREATE INDEX alert_messages_destination ON alert_messages (destinationId)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE alert_messages');
    await queryRunner.query('DROP TABLE alert_destinations');
    await queryRunner.query('DROP TABLE alert_rules');
    await queryRunner.query('DROP TABLE alerts');
  }
}
