import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the outbox of virtual machine activity: one row for each action
 * Rebroid ran on a machine and each change it saw happen outside Rebroid,
 * kept until the web app has recorded it in the audit log. `occurredAt` is
 * the ISO time of the change, so rows past the audit retention can be dropped
 * without reading the payload.
 */
export class AddVirtualMachineActivityOutbox1800000015000 implements MigrationInterface {
  name = 'AddVirtualMachineActivityOutbox1800000015000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE virtual_machine_activity_outbox (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      occurredAt varchar NOT NULL,
      payload text NOT NULL
    )`);
    await queryRunner.query(
      'CREATE INDEX virtual_machine_activity_outbox_occurred_idx ON virtual_machine_activity_outbox (occurredAt)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX virtual_machine_activity_outbox_occurred_idx',
    );
    await queryRunner.query('DROP TABLE virtual_machine_activity_outbox');
  }
}
